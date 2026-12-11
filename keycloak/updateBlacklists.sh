#!/bin/bash -ex

echo Updating the password blacklists

rm -f password-blacklists/Dutch_common-pasword-list.txt password-blacklists/Pwdb_top-1000000.txt
wget --directory-prefix password-blacklists/ Dutch_common-pasword-list.txt https://raw.githubusercontent.com/danielmiessler/SecLists/refs/heads/master/Passwords/Common-Credentials/Language-Specific/Dutch_common-pasword-list.txt
wget --directory-prefix password-blacklists/ Pwdb_top-1000000.txt https://raw.githubusercontent.com/danielmiessler/SecLists/refs/heads/master/Passwords/Common-Credentials/Pwdb_top-1000000.txt

git add password-blacklists
git commit -m"Password blacklists updated from seclist $(date +%Y%m%d%H%M)"
