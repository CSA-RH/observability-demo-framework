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

# Receive the build arguments
ARG VITE_OBSERVABILITY_DEMO_API
ARG VITE_KEYCLOAK_URL

# Write all variables to .env in a single RUN instruction and Build the React app
RUN echo -e "VITE_OBSERVABILITY_DEMO_API=${VITE_OBSERVABILITY_DEMO_API}\nVITE_KEYCLOAK_URL=${VITE_KEYCLOAK_URL}\nVITE_KEYCLOAK_REALM=csa\nVITE_KEYCLOAK_CLIENT_ID=webauth" > .env

RUN npm run build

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

# Expose port 8080 (default for UBI9 Nginx)
EXPOSE 8080

# Start the Nginx server
CMD ["nginx", "-g", "daemon off;"]