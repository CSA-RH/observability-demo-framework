{{/*
Fully-qualified image reference.
Usage: {{ include "obs.image" (dict "image" .Values.images.frontend "root" .) }}
*/}}
{{- define "obs.image" -}}
{{- $registry := .root.Values.images.registry | default (printf "image-registry.openshift-image-registry.svc:5000/%s" .root.Values.imagesNamespace) -}}
{{- printf "%s/%s:%s" (trimSuffix "/" $registry) .image.name (include "obs.imageTag" .root) -}}
{{- end -}}

{{/*
Tag of every lab image: `latest` by default with in-cluster builds; with a registry, the release
(required, so an official install always pins a version).
*/}}
{{- define "obs.imageTag" -}}
{{- if .Values.images.registry -}}
{{- required "images.tag is required with images.registry (the release, e.g. v1.2.0)" .Values.images.tag -}}
{{- else -}}
{{- .Values.images.tag | default "latest" -}}
{{- end -}}
{{- end -}}

{{/*
images.registry split for the orchestrator: IMAGE_REGISTRY (host) and IMAGE_NAMESPACE (the rest),
e.g. quay.io/observability-lab -> quay.io + observability-lab.
*/}}
{{- define "obs.registryHost" -}}
{{- index (regexSplit "/" (trimSuffix "/" .Values.images.registry) 2) 0 -}}
{{- end -}}
{{- define "obs.registryNamespace" -}}
{{- $parts := regexSplit "/" (trimSuffix "/" .Values.images.registry) 2 -}}
{{- if lt (len $parts) 2 -}}
{{- fail "images.registry must include the organization, e.g. quay.io/observability-lab" -}}
{{- end -}}
{{- index $parts 1 -}}
{{- end -}}

{{/*
`image.openshift.io/triggers` value for a Deployment container fed by an in-cluster ImageStreamTag:
a finished build rolls the Deployment out with the new image digest.
The ImageStreams live in imagesNamespace.
Usage: {{ include "obs.imageTrigger" (dict "image" .Values.images.frontend "container" "obs-console" "root" .) }}
*/}}
{{- define "obs.imageTrigger" -}}
{{- $from := dict "kind" "ImageStreamTag" "name" (printf "%s:%s" .image.name (include "obs.imageTag" .root)) "namespace" .root.Values.imagesNamespace -}}
{{- $fieldPath := printf "spec.template.spec.containers[?(@.name==\"%s\")].image" .container -}}
{{- list (dict "from" $from "fieldPath" $fieldPath) | toJson -}}
{{- end -}}
