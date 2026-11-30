#!/usr/bin/env bash
# Run a fork test, and once more if it fails: public upstream RPCs rate-limit forks ("Missing or invalid parameters").
# Every fork script deploys fresh contracts and uses a fresh random wallet, so a second run starts clean.
"$@" && exit 0
echo "retry: first run failed, waiting 20s and running once more"
sleep 20
"$@"
