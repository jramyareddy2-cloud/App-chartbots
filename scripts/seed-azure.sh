#!/usr/bin/env bash
# R-Cloud-AI: seed a small, low-cost sample estate in a new Azure subscription.
# Run in Azure Cloud Shell (Bash).  Usage:  bash seed-azure.sh        (create)
#                                          bash seed-azure.sh down   (delete everything it made)
# Uses B1s (750 free hours a month for 12 months on free accounts), an F1 (free)
# App Service plan and a small Standard_LRS storage account.
set -euo pipefail

RG="rg-r-cloud-ai-demo"
LOC="${LOC:-eastus}"
SUFFIX="$(az account show --query id -o tsv | tr -d '-' | cut -c1-8)"
STORAGE="rcloudailogs${SUFFIX}"
WEBAPP="storefront-web-${SUFFIX}"
TAGS="managed-by=r-cloud-ai env=dev"

if [[ "${1:-}" == "down" ]]; then
  az group delete -n "$RG" --yes --no-wait
  echo "Deleting resource group $RG in the background (a few minutes)."
  exit 0
fi

echo "Resource group..."
az group create -n "$RG" -l "$LOC" --tags $TAGS -o none

echo "Network..."
az network vnet create -g "$RG" -n vnet-prod --address-prefix 10.20.0.0/16 \
  --subnet-name default --subnet-prefix 10.20.1.0/24 --tags $TAGS -o none

echo "VM (B1s)..."
az vm create -g "$RG" -n jumpbox-01 --image Ubuntu2204 --size Standard_B1s \
  --vnet-name vnet-prod --subnet default --public-ip-sku Standard \
  --admin-username azureuser --generate-ssh-keys --tags $TAGS -o none
az vm auto-shutdown -g "$RG" -n jumpbox-01 --time 2000 -o none

echo "Storage account..."
az storage account create -n "$STORAGE" -g "$RG" -l "$LOC" --sku Standard_LRS \
  --kind StorageV2 --min-tls-version TLS1_2 --allow-blob-public-access false --tags $TAGS -o none

echo "App Service (F1, free)..."
az appservice plan create -g "$RG" -n storefront-plan --sku F1 --is-linux --tags $TAGS -o none
az webapp create -g "$RG" -p storefront-plan -n "$WEBAPP" --runtime "NODE:20-lts" --tags $TAGS -o none

echo
az resource list -g "$RG" --query "[].{name:name,type:type}" -o table
echo "Web app: https://${WEBAPP}.azurewebsites.net"
echo "Done. Delete it all later with:  bash seed-azure.sh down"
