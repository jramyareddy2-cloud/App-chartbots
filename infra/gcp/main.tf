# R-Cloud-AI sample estate on Google Cloud: free-tier sized.
# Works with Terraform >= 1.6 and OpenTofu >= 1.6:
#   tofu init && tofu apply -var project_id=YOUR_PROJECT     (or terraform ...)
#   tofu destroy -var project_id=YOUR_PROJECT                 to remove it all

terraform {
  required_version = ">= 1.6"
  required_providers {
    google = { source = "hashicorp/google", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
}

variable "project_id" { type = string }
variable "region" {
  type    = string
  default = "us-central1" # Always Free e2-micro and 5 GB storage apply in us-central1, us-east1, us-west1
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  labels = { managed-by = "r-cloud-ai", env = "dev" }
}

resource "google_project_service" "apis" {
  for_each           = toset(["compute.googleapis.com", "run.googleapis.com", "storage.googleapis.com"])
  service            = each.key
  disable_on_destroy = false
}

resource "google_compute_network" "vpc" {
  name                    = "rcloudai-vpc"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.apis]
}

resource "google_compute_subnetwork" "subnet" {
  name          = "rcloudai-subnet"
  region        = var.region
  network       = google_compute_network.vpc.id
  ip_cidr_range = "10.10.0.0/20"
}

resource "google_compute_firewall" "http" {
  name          = "rcloudai-allow-http"
  network       = google_compute_network.vpc.name
  target_tags   = ["web"]
  source_ranges = ["0.0.0.0/0"]
  allow {
    protocol = "tcp"
    ports    = ["80"]
  }
}

resource "google_compute_instance" "web" {
  name         = "web-frontend-1"
  zone         = "${var.region}-a"
  machine_type = "e2-micro"
  tags         = ["web"]
  labels       = local.labels

  boot_disk {
    initialize_params {
      image = "debian-cloud/debian-12"
      size  = 10
    }
  }

  network_interface {
    subnetwork = google_compute_subnetwork.subnet.id
    access_config {}
  }

  metadata_startup_script = "apt-get update -y && apt-get install -y nginx && echo '<h1>R-Cloud-AI web-frontend-1</h1>' > /var/www/html/index.html"
}

resource "random_id" "suffix" {
  byte_length = 3
}

resource "google_storage_bucket" "assets" {
  name                        = "rcloudai-assets-${random_id.suffix.hex}"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = true
  labels                      = local.labels
  depends_on                  = [google_project_service.apis]
}

resource "google_cloud_run_v2_service" "api" {
  name                = "pricing-api"
  location            = var.region
  deletion_protection = false
  labels              = local.labels

  template {
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }
    containers {
      image = "us-docker.pkg.dev/cloudrun/container/hello"
    }
  }
  depends_on = [google_project_service.apis]
}

output "web_ip" { value = google_compute_instance.web.network_interface[0].access_config[0].nat_ip }
output "bucket" { value = google_storage_bucket.assets.name }
output "run_url" { value = google_cloud_run_v2_service.api.uri }
