#!/bin/bash

# This script tells the Vercel build environment to install system-level dependencies.
echo "--- Installing system dependencies for node-canvas ---"
yum install -y cairo-devel pango-devel libjpeg-turbo-devel giflib-devel librsvg2-devel pixman-devel

# After installing dependencies, proceed with the standard npm install.
echo "--- System dependencies installed. Running npm install. ---"
npm install