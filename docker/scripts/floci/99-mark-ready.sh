#!/bin/sh
# Floci runs start.d scripts after HTTP is already up, and a failed or timed-out
# script aborts the rest. This file is the Compose healthcheck: it appears only
# after every earlier script has exited 0.
touch /tmp/floci-init-ready
