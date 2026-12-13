"""Turn a provisioning spec into real commands and Terraform / OpenTofu HCL."""
from __future__ import annotations

from .catalog import normalize

GCP_PROJECT_VAR = "var.project_id"
AZ_RG = "rg-r-cloud-ai"


def _apis(s: dict) -> list[str]:
    return [a for a in s["size"].split(", ") if a]


def cli(spec: dict, target: dict | None = None) -> str:
    s = normalize(spec)
    if s["kind"] == "apis":
        apis = _apis(s) or (["SERVICE.googleapis.com"] if s["cloud"] == "gcp" else ["Microsoft.PROVIDER"])
        if s["cloud"] == "gcp":
            pid = target["id"] if target and target.get("cloud") == "gcp" else "$PROJECT_ID"
            return (f"gcloud services enable \\\n  " + " \\\n  ".join(apis) + f" \\\n  --project={pid}\n"
                    f"# check: gcloud services list --enabled --project={pid}")
        return ("# Resource providers are registered for the whole subscription.\n"
                + "\n".join(f"az provider register --namespace {a} --wait" for a in apis)
                + "\n# check: az provider list --query \"[?registrationState=='Registered'].namespace\" -o tsv")
    rg_name = target["id"] if target and target.get("cloud") == "azure" else AZ_RG
    n, r, z, env = s["name"], s["region"], s["region"] + "-a", s["env"]
    if s["cloud"] == "gcp":
        body = {
            "vm": f"gcloud compute instances create {n} \\\n  --zone={z} --machine-type={s['size']} \\\n  --image-family=debian-12 --image-project=debian-cloud \\\n  --labels=env={env},managed-by=r-cloud-ai",
            "k8s": f"gcloud container clusters create {n} \\\n  --region={r} --num-nodes={max(1, -(-s['count'] // 3))} --machine-type={s['size']} \\\n  --release-channel=regular --enable-autoscaling --min-nodes=1 --max-nodes={s['count']} \\\n  --labels=env={env},managed-by=r-cloud-ai",
            "sql": f"gcloud sql instances create {n} \\\n  --database-version=POSTGRES_16 --tier={s['size']} --region={r} \\\n  --availability-type={'REGIONAL' if env == 'prod' else 'ZONAL'} --storage-auto-increase",
            "storage": f"gcloud storage buckets create gs://{n} \\\n  --location={r} --uniform-bucket-level-access --public-access-prevention",
            "serverless": f"gcloud run deploy {n} \\\n  --image=us-docker.pkg.dev/cloudrun/container/hello --region={r} \\\n  --min-instances={s['count']} --labels=env={env}",
            "network": f"gcloud compute networks create {n} --subnet-mode=custom\ngcloud compute networks subnets create {n}-{r} \\\n  --network={n} --region={r} --range=10.10.0.0/20",
        }
        pid = target["id"] if target and target.get("cloud") == "gcp" else "$PROJECT_ID"
        return f"gcloud config set project {pid}\n" + body.get(s["kind"], "# unsupported")
    size = "Standard_" + s["size"]
    body = {
        "vm": f"az vm create -g {rg_name} -n {n} -l {r} --image Ubuntu2204 --size {size} \\\n  --admin-username azureuser --generate-ssh-keys --tags env={env} managed-by=r-cloud-ai",
        "k8s": f"az aks create -g {rg_name} -n {n} -l {r} --node-count {s['count']} --node-vm-size {size} \\\n  --enable-cluster-autoscaler --min-count 1 --max-count {s['count'] * 2} --generate-ssh-keys",
        "sql": f"az sql server create -g {rg_name} -n {n}-srv -l {r} --admin-user sqladmin --admin-password \"$SQL_PASSWORD\"\naz sql db create -g {rg_name} -s {n}-srv -n {n} --service-objective {s['size']}",
        "storage": f"az storage account create -n {n} -g {rg_name} -l {r} --sku {s['size'].split(' ')[0]} \\\n  --kind StorageV2 --min-tls-version TLS1_2 --allow-blob-public-access false",
        "serverless": f"az appservice plan create -g {rg_name} -n {n}-plan -l {r} --sku {s['size']} --is-linux --number-of-workers {s['count']}\naz webapp create -g {rg_name} -p {n}-plan -n {n} --runtime \"NODE:20-lts\"",
        "network": f"az network vnet create -g {rg_name} -n {n} -l {r} --address-prefix {s['size']} \\\n  --subnet-name default --subnet-prefix 10.20.1.0/24",
    }
    if target:  # the resource group already exists
        return body.get(s["kind"], "# unsupported")
    return f"az group create -n {rg_name} -l {r} --output none\n" + body.get(s["kind"], "# unsupported")


def _id(name: str) -> str:
    return name.replace("-", "_")


def terraform(spec: dict, target: dict | None = None) -> str:
    """Standalone HCL; works with `terraform` and `tofu` alike. With a target, it points at that existing project or resource group."""
    s = normalize(spec)
    n, r, i, env = s["name"], s["region"], _id(s["name"]), s["env"]
    if s["kind"] == "apis":
        apis = _apis(s)
        if s["cloud"] == "gcp":
            var = (f'variable "project_id" {{\n  type    = string\n  default = "{target["id"]}"\n}}\n\n' if target
                   else 'variable "project_id" { type = string }\n\n')
            lst = "".join(f'    "{a}",\n' for a in apis)
            return ('terraform {\n  required_providers {\n    google = { source = "hashicorp/google", version = "~> 6.0" }\n  }\n}\n\n'
                    + var + 'provider "google" {\n  project = var.project_id\n}\n\n'
                    + f'# Turns on {len(apis)} API{"" if len(apis) == 1 else "s"}. Destroying this leaves them on, so nothing that uses them breaks.\n'
                    + f'resource "google_project_service" "{i}" {{\n  for_each = toset([\n{lst}  ])\n\n'
                    + '  project                    = var.project_id\n  service                    = each.value\n'
                    + '  disable_on_destroy         = false\n  disable_dependent_services = false\n}\n')
        body = "".join(f'resource "azurerm_resource_provider_registration" "{_id(a.split(".", 1)[1].lower())}" {{\n  name = "{a}"\n}}\n\n' for a in apis)
        return ('terraform {\n  required_providers {\n    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }\n  }\n}\n\n'
                'variable "subscription_id" { type = string }\n\n'
                '# Register only the providers listed below, so Terraform manages them explicitly.\n'
                'provider "azurerm" {\n  features {}\n  subscription_id                 = var.subscription_id\n'
                '  resource_provider_registrations = "none"\n}\n\n'
                '# Resource providers are registered for the whole subscription.\n' + body).rstrip("\n") + "\n"
    if s["cloud"] == "gcp":
        var = (f'variable "project_id" {{\n  type    = string\n  default = "{target["id"]}"\n}}\n\n' if target
               else 'variable "project_id" { type = string }\n\n')
        head = ('terraform {\n  required_providers {\n    google = { source = "hashicorp/google", version = "~> 6.0" }\n  }\n}\n\n'
                + var + f'provider "google" {{\n  project = var.project_id\n  region  = "{r}"\n}}\n\n')
        labels = f'{{ env = "{env}", managed-by = "r-cloud-ai" }}'
        body = {
            "vm": f'resource "google_compute_instance" "{i}" {{\n  name         = "{n}"\n  zone         = "{r}-a"\n  machine_type = "{s["size"]}"\n  labels       = {labels}\n\n  boot_disk {{\n    initialize_params {{ image = "debian-cloud/debian-12" }}\n  }}\n\n  network_interface {{\n    network = "default"\n    access_config {{}}\n  }}\n}}\n',
            "k8s": f'resource "google_container_cluster" "{i}" {{\n  name                     = "{n}"\n  location                 = "{r}"\n  remove_default_node_pool = true\n  initial_node_count       = 1\n  deletion_protection      = false\n  resource_labels          = {labels}\n}}\n\nresource "google_container_node_pool" "{i}_nodes" {{\n  name       = "{n}-pool"\n  cluster    = google_container_cluster.{i}.id\n  location   = "{r}"\n  node_count = {max(1, -(-s["count"] // 3))}\n\n  autoscaling {{\n    min_node_count = 1\n    max_node_count = {s["count"]}\n  }}\n\n  node_config {{ machine_type = "{s["size"]}" }}\n}}\n',
            "sql": f'resource "google_sql_database_instance" "{i}" {{\n  name                = "{n}"\n  region              = "{r}"\n  database_version    = "POSTGRES_16"\n  deletion_protection = {"true" if env == "prod" else "false"}\n\n  settings {{\n    tier              = "{s["size"]}"\n    availability_type = "{"REGIONAL" if env == "prod" else "ZONAL"}"\n    disk_autoresize   = true\n    user_labels       = {labels}\n    backup_configuration {{ enabled = true }}\n  }}\n}}\n',
            "storage": f'resource "google_storage_bucket" "{i}" {{\n  name                        = "{n}"\n  location                    = "{r}"\n  uniform_bucket_level_access = true\n  public_access_prevention    = "enforced"\n  labels                      = {labels}\n}}\n',
            "serverless": f'resource "google_cloud_run_v2_service" "{i}" {{\n  name     = "{n}"\n  location = "{r}"\n  labels   = {labels}\n\n  template {{\n    scaling {{ min_instance_count = {s["count"]} }}\n    containers {{ image = "us-docker.pkg.dev/cloudrun/container/hello" }}\n  }}\n}}\n',
            "network": f'resource "google_compute_network" "{i}" {{\n  name                    = "{n}"\n  auto_create_subnetworks = false\n}}\n\nresource "google_compute_subnetwork" "{i}_{_id(r)}" {{\n  name          = "{n}-{r}"\n  region        = "{r}"\n  network       = google_compute_network.{i}.id\n  ip_cidr_range = "10.10.0.0/20"\n}}\n',
        }
        return head + body.get(s["kind"], "# unsupported\n")
    if target:
        group = ('# The resource group already exists: read it, do not create it.\n'
                 f'data "azurerm_resource_group" "rg" {{\n  name = "{target["id"]}"\n}}\n\n')
        src, loc = "data.azurerm_resource_group.rg", f'"{r}"'
    else:
        group = f'resource "azurerm_resource_group" "rg" {{\n  name     = "{AZ_RG}"\n  location = "{r}"\n}}\n\n'
        src, loc = "azurerm_resource_group.rg", "azurerm_resource_group.rg.location"
    head = ('terraform {\n  required_providers {\n    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }\n  }\n}\n\n'
            'variable "subscription_id" { type = string }\n\n'
            'provider "azurerm" {\n  features {}\n  subscription_id = var.subscription_id\n}\n\n' + group)
    rg = f"{src}.name"
    tags = f'{{ env = "{env}", managed-by = "r-cloud-ai" }}'
    size = "Standard_" + s["size"]
    body = {
        "vm": f'resource "azurerm_virtual_network" "{i}_vnet" {{\n  name                = "{n}-vnet"\n  resource_group_name = {rg}\n  location            = {loc}\n  address_space       = ["10.20.0.0/16"]\n}}\n\nresource "azurerm_subnet" "{i}_subnet" {{\n  name                 = "default"\n  resource_group_name  = {rg}\n  virtual_network_name = azurerm_virtual_network.{i}_vnet.name\n  address_prefixes     = ["10.20.1.0/24"]\n}}\n\nresource "azurerm_network_interface" "{i}_nic" {{\n  name                = "{n}-nic"\n  resource_group_name = {rg}\n  location            = {loc}\n  ip_configuration {{\n    name                          = "primary"\n    subnet_id                     = azurerm_subnet.{i}_subnet.id\n    private_ip_address_allocation = "Dynamic"\n  }}\n}}\n\nresource "azurerm_linux_virtual_machine" "{i}" {{\n  name                  = "{n}"\n  resource_group_name   = {rg}\n  location              = {loc}\n  size                  = "{size}"\n  admin_username        = "azureuser"\n  network_interface_ids = [azurerm_network_interface.{i}_nic.id]\n  tags                  = {tags}\n\n  admin_ssh_key {{\n    username   = "azureuser"\n    public_key = file("~/.ssh/id_rsa.pub")\n  }}\n\n  os_disk {{\n    caching              = "ReadWrite"\n    storage_account_type = "Standard_LRS"\n  }}\n\n  source_image_reference {{\n    publisher = "Canonical"\n    offer     = "0001-com-ubuntu-server-jammy"\n    sku       = "22_04-lts-gen2"\n    version   = "latest"\n  }}\n}}\n',
        "k8s": f'resource "azurerm_kubernetes_cluster" "{i}" {{\n  name                = "{n}"\n  resource_group_name = {rg}\n  location            = {loc}\n  dns_prefix          = "{n}"\n  tags                = {tags}\n\n  default_node_pool {{\n    name                 = "nodepool1"\n    vm_size              = "{size}"\n    auto_scaling_enabled = true\n    min_count            = 1\n    max_count            = {s["count"] * 2}\n    node_count           = {s["count"]}\n  }}\n\n  identity {{ type = "SystemAssigned" }}\n}}\n',
        "sql": f'variable "sql_admin_password" {{\n  type      = string\n  sensitive = true\n}}\n\nresource "azurerm_mssql_server" "{i}_srv" {{\n  name                         = "{n}-srv"\n  resource_group_name          = {rg}\n  location                     = {loc}\n  version                      = "12.0"\n  administrator_login          = "sqladmin"\n  administrator_login_password = var.sql_admin_password\n  minimum_tls_version          = "1.2"\n}}\n\nresource "azurerm_mssql_database" "{i}" {{\n  name      = "{n}"\n  server_id = azurerm_mssql_server.{i}_srv.id\n  sku_name  = "{s["size"]}"\n  tags      = {tags}\n}}\n',
        "storage": f'resource "azurerm_storage_account" "{i}" {{\n  name                            = "{n}"\n  resource_group_name             = {rg}\n  location                        = {loc}\n  account_tier                    = "Standard"\n  account_replication_type        = "{"GRS" if "GRS" in s["size"] else "LRS"}"\n  min_tls_version                 = "TLS1_2"\n  allow_nested_items_to_be_public = false\n  tags                            = {tags}\n}}\n',
        "serverless": f'resource "azurerm_service_plan" "{i}_plan" {{\n  name                = "{n}-plan"\n  resource_group_name = {rg}\n  location            = {loc}\n  os_type             = "Linux"\n  sku_name            = "{s["size"]}"\n  worker_count        = {s["count"]}\n}}\n\nresource "azurerm_linux_web_app" "{i}" {{\n  name                = "{n}"\n  resource_group_name = {rg}\n  location            = {loc}\n  service_plan_id     = azurerm_service_plan.{i}_plan.id\n  tags                = {tags}\n\n  site_config {{\n    application_stack {{ node_version = "20-lts" }}\n  }}\n}}\n',
        "network": f'resource "azurerm_virtual_network" "{i}" {{\n  name                = "{n}"\n  resource_group_name = {rg}\n  location            = {loc}\n  address_space       = ["{s["size"]}"]\n  tags                = {tags}\n}}\n\nresource "azurerm_subnet" "{i}_default" {{\n  name                 = "default"\n  resource_group_name  = {rg}\n  virtual_network_name = azurerm_virtual_network.{i}.name\n  address_prefixes     = ["10.20.1.0/24"]\n}}\n',
    }
    return head + body.get(s["kind"], "# unsupported\n")
