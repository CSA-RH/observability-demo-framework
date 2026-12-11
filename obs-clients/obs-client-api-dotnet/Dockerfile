# UBI 9 .NET 10 from the public registry (no login needed)
FROM registry.access.redhat.com/ubi9/dotnet-100:1796911595@sha256:36314ab6cd22cb6660a1bbdf68af039899e04f230e13594831db627d1ad02c79 AS build
WORKDIR /opt/app-root

USER root
COPY *.csproj ./
RUN dotnet restore
COPY . ./
# Ensure no stale local OpenTelemetry DLLs are copied into output
RUN dotnet publish obs-client-api-dotnet.csproj -c Release -o out && \
    rm -f out/OpenTelemetry*.dll

FROM registry.access.redhat.com/ubi9/dotnet-100:1796911595@sha256:36314ab6cd22cb6660a1bbdf68af039899e04f230e13594831db627d1ad02c79 AS runtime
WORKDIR /opt/app-root

COPY --from=build /opt/app-root/out .
EXPOSE 8080

ENTRYPOINT ["dotnet", "obs-client-api-dotnet.dll"]

