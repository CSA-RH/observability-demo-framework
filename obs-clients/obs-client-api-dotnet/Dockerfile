# UBI 9 .NET 10 from the public registry (no login needed)
FROM registry.access.redhat.com/ubi9/dotnet-100:9.9-1795409040@sha256:b6cd3eda409eef84fb840930bd78570c5d8b5deffe9be4c33e217f147b5607e7 AS build
WORKDIR /opt/app-root

USER root
COPY *.csproj ./
RUN dotnet restore
COPY . ./
# Ensure no stale local OpenTelemetry DLLs are copied into output
RUN dotnet publish obs-client-api-dotnet.csproj -c Release -o out && \
    rm -f out/OpenTelemetry*.dll

FROM registry.access.redhat.com/ubi9/dotnet-100:9.9-1795409040@sha256:b6cd3eda409eef84fb840930bd78570c5d8b5deffe9be4c33e217f147b5607e7 AS runtime
WORKDIR /opt/app-root

COPY --from=build /opt/app-root/out .
EXPOSE 8080

ENTRYPOINT ["dotnet", "obs-client-api-dotnet.dll"]

