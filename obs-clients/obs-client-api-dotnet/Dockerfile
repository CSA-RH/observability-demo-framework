# UBI 9 .NET 10 from the public registry (no login needed)
FROM registry.access.redhat.com/ubi9/dotnet-100:1797534170@sha256:abe73cb7828b1ac3dd42d3d30b239057dbb114c96d2c3a41d82b412de3d9e660 AS build
WORKDIR /opt/app-root

USER root
COPY *.csproj ./
RUN dotnet restore
COPY . ./
# Ensure no stale local OpenTelemetry DLLs are copied into output
RUN dotnet publish obs-client-api-dotnet.csproj -c Release -o out && \
    rm -f out/OpenTelemetry*.dll

FROM registry.access.redhat.com/ubi9/dotnet-100:1797534170@sha256:abe73cb7828b1ac3dd42d3d30b239057dbb114c96d2c3a41d82b412de3d9e660 AS runtime
WORKDIR /opt/app-root

COPY --from=build /opt/app-root/out .
EXPOSE 8080

ENTRYPOINT ["dotnet", "obs-client-api-dotnet.dll"]

