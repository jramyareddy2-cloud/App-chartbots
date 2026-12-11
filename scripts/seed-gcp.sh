#!/usr/bin/env bash
# Meridian: seed a small, low-cost sample estate in a new Google Cloud project.
# Run in Cloud Shell.  Usage:  bash seed-gcp.sh        (create)
#                              bash seed-gcp.sh down   (delete everything it made)
# Sizes stay inside the Always Free tier where one exists (e2-micro in us-central1,
# 5 GB of Standard storage in a US region, Cloud Run requests). Billing must be enabled.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null)}"
REGION="us-central1"
ZONE="us-central1-a"
SUFFIX="$(echo -n "$PROJECT_ID" | md5sum | cut -c1-6)"
BUCKET="meridian-assets-${SUFFIX}"
LABELS="managed-by=meridian,env=dev"

if [[ -z "$PROJECT_ID" ]]; then echo "Set PROJECT_ID first: export PROJECT_ID=my-project"; exit 1; fi
gcloud config set project "$PROJECT_ID" >/dev/null

if [[ "${1:-}" == "down" ]]; then
  gcloud run services delete pricing-api --region="$REGION" --quiet || true
  gcloud compute instances delete web-frontend-1 --zone="$ZONE" --quiet || true
  gcloud storage rm -r "gs://${BUCKET}" || true
  gcloud compute firewall-rules delete meridian-allow-http --quiet || true
  gcloud compute networks subnets delete meridian-subnet --region="$REGION" --quiet || true
  gcloud compute networks delete meridian-vpc --quiet || true
  echo "Meridian sample estate removed from $PROJECT_ID."
  exit 0
fi

echo "Enabling APIs (first run takes a minute)..."
gcloud services enable compute.googleapis.com run.googleapis.com storage.googleapis.com

echo "Network..."
gcloud compute networks create meridian-vpc --subnet-mode=custom || true
gcloud compute networks subnets create meridian-subnet --network=meridian-vpc \
  --region="$REGION" --range=10.10.0.0/20 || true
gcloud compute firewall-rules create meridian-allow-http --network=meridian-vpc \
  --allow=tcp:80 --target-tags=web --source-ranges=0.0.0.0/0 || true

echo "VM (e2-micro, free tier)..."
gcloud compute instances create web-frontend-1 --zone="$ZONE" --machine-type=e2-micro \
  --subnet=meridian-subnet --tags=web --labels="$LABELS" \
  --image-family=debian-12 --image-project=debian-cloud \
  --metadata=startup-script='#!/bin/bash
apt-get update -y && apt-get install -y nginx
echo "<h1>Meridian web-frontend-1</h1>" > /var/www/html/index.html' || true

echo "Bucket..."
gcloud storage buckets create "gs://${BUCKET}" --location="$REGION" \
  --uniform-bucket-level-access --public-access-prevention || true
echo "hello from meridian" | gcloud storage cp - "gs://${BUCKET}/hello.txt"

echo "Cloud Run service (scales to zero)..."
gcloud run deploy pricing-api --image=us-docker.pkg.dev/cloudrun/container/hello \
  --region="$REGION" --min-instances=0 --max-instances=2 --labels="$LABELS" \
  --allow-unauthenticated --quiet

echo
gcloud compute instances list --filter="labels.managed-by=meridian" --format="table(name,zone,machineType.basename(),status)"
gcloud run services list --region="$REGION" --format="table(metadata.name,status.url)"
echo "Done. Delete it all later with:  bash seed-gcp.sh down"
