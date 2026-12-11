#!/bin/bash -e

if [ -f $file docker/assets/password-blacklists/blacklist.txt ]; then
  echo Password blacklist.txt exists - skipping merging
else
  echo Merging password blacklists
  mkdir -p docker/assets/password-blacklists
  sort -u password-blacklists/*.txt >docker/assets/password-blacklists/blacklist.txt
fi