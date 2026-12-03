# Stage 1: Build the React app using Red Hat UBI Node.js 24 image
FROM registry.access.redhat.com/ubi9/nodejs-24:1795496937@sha256:0067c15398ece743e462637c8581b1b31027a7a2d3112e610ad700bde3b03f1b AS build

# Set working directory
WORKDIR /app

# Use root user to copy files and set permissions
USER 0

# Copy package.json and package-lock.json (if available)
COPY package*.json ./

# Install exactly the lockfile's dependencies (fails if package.json and the lockfile disagree)
RUN npm ci --no-audit --no-fund

# Copy the rest of the application source code
COPY . .

# Build without cluster-specific values: the API and Keycloak URLs are read at runtime from
# /config.js (misc/write-runtime-config.sh), so the image works on any cluster.
RUN rm -f .env .env.* && npm run build

# Set permissions for the /app directory
RUN chown -R 1001:0 /app

# Switch to the non-root user
USER 1001

# Stage 2: Serve the React app using UBI9 Nginx (pinned tag@digest: Dependabot bumps it)
FROM registry.access.redhat.com/ubi9/nginx-124:1796265226@sha256:49fbae3ebb6aa8be3944137abc5de4e6bca0b3aae731ef65797314eab65cf3ae

# Use non-root user
USER 1001

# Copy the built React app from the build stage
COPY --chown=1001:0 --from=build /app/dist /opt/app-root/src
COPY misc/react-app.conf /opt/app-root/etc/nginx.default.d/
COPY misc/write-runtime-config.sh /opt/app-root/bin/write-runtime-config.sh

# OpenShift runs the container with a random UID in group 0: /config.js must be group-writable.
USER 0
RUN chmod 0755 /opt/app-root/bin/write-runtime-config.sh \
    && chmod g+w /opt/app-root/src && rm -f /opt/app-root/src/config.js
USER 1001

# Expose port 8080 (default for UBI9 Nginx)
EXPOSE 8080

# Write /config.js from the environment, then start nginx
CMD ["/opt/app-root/bin/write-runtime-config.sh", "nginx", "-g", "daemon off;"]