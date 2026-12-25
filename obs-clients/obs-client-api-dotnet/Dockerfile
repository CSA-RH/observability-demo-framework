# UBI 9 .NET 10 from the public registry (no login needed)
FROM registry.access.redhat.com/ubi9/dotnet-100:1798066067@sha256:2c9a69487e7ce48f7de810ae9b3f99454363f91baebba476d23d84e079df9357 AS build
WORKDIR /opt/app-root

USER root
COPY *.csproj ./
RUN dotnet restore
COPY . ./
# Ensure no stale local OpenTelemetry DLLs are copied into output
RUN dotnet publish obs-client-api-dotnet.csproj -c Release -o out && \
    rm -f out/OpenTelemetry*.dll

FROM registry.access.redhat.com/ubi9/dotnet-100:1798066067@sha256:2c9a69487e7ce48f7de810ae9b3f99454363f91baebba476d23d84e079df9357 AS runtime
WORKDIR /opt/app-root

COPY --from=build /opt/app-root/out .
EXPOSE 8080

ENTRYPOINT ["dotnet", "obs-client-api-dotnet.dll"]

