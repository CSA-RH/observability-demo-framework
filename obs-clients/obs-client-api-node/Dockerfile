# Install the application dependencies in a full UBI Node docker image
FROM registry.access.redhat.com/ubi9/nodejs-24:1798089313@sha256:16e7d1ce92cf234071443de9794ed6d78b8fc84cf02a997796f489853159a557

# Copy the manifest and the lockfile: the image gets exactly the audited dependency tree
COPY package.json package-lock.json ./

# Install app dependencies (clean, reproducible install from the lockfile)
RUN npm ci --omit=dev

# Copy the dependencies into a minimal Node.js image
FROM registry.access.redhat.com/ubi9/nodejs-24-minimal:1798034830@sha256:3eec700861f339af1ba0b5c9101c2e16a46b16a9dc6891d692a48c53d6da65b1

# Install app dependencies
COPY --from=0 /opt/app-root/src/node_modules /opt/app-root/src/node_modules
COPY ./app/ /opt/app-root/src/app
COPY package.json /opt/app-root/src/

RUN ls -l /opt/app-root/src/

ENV NODE_ENV production
ENV PORT 8080
EXPOSE 8080
CMD ["npm", "start"]