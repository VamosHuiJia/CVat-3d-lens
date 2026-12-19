#!/usr/bin/env bash
set -euo pipefail

install_dir=${1:-/home/huy/cvat-2.84.0-sam3}
action=${2:-install}
data_dir=${3:-}
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
cd -- "$install_dir"
test -f docker-compose.yml || { echo 'Not a CVAT installation directory.' >&2; exit 1; }
override=docker-compose.override.yml
marker='# Managed by CVAT Point Contrast v1'
project=$(docker inspect cvat_ui --format '{{ index .Config.Labels "com.docker.compose.project" }}')
working_dir=$(docker inspect cvat_ui --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}')
config_files=$(docker inspect cvat_ui --format '{{ index .Config.Labels "com.docker.compose.project.config_files" }}')
[[ -n "$project" && -n "$config_files" && "$working_dir" == "$(pwd -P)" ]] || {
    echo 'Select the active CVAT installation directory before installing viewer tools.' >&2
    exit 1
}
compose=(docker compose -p "$project" --project-directory "$working_dir")
IFS=',' read -r -a active_configs <<< "$config_files"
for config_file in "${active_configs[@]}"; do
    [[ "$config_file" == "$working_dir/$override" ]] && continue
    test -f "$config_file" || { echo "Missing active Compose file: $config_file" >&2; exit 1; }
    compose+=(-f "$config_file")
done
if [[ -e "$override" ]] && ! grep -qxF "$marker" "$override"; then
    echo 'An existing Compose override needs to be merged manually. It has not been changed.' >&2
    exit 1
fi
if [[ "$action" == remove ]]; then
    if [[ -f "$override" ]]; then rm -- "$override"; fi
    "${compose[@]}" up -d --no-deps --force-recreate cvat_ui
    echo 'Local CVAT viewer tools removed. Refresh the browser.'
    exit 0
fi
[[ "$action" == install ]] || { echo 'Action must be install or remove.' >&2; exit 1; }
image=$(docker inspect cvat_ui --format '{{.Config.Image}}')
case "$image" in
    cvat/ui:v2.74.1|cvat/ui:v2.83.0|cvat/ui:v2.84.0|cvat/ui:v2.84.0-sam3) ;;
    *) echo 'Supported CVAT UI: v2.74.1, v2.83.0, v2.84.0, v2.84.0-sam3.' >&2; exit 1 ;;
esac
# Validate calibration before touching the active installation.
calibration_args=()
if [[ -f "$source_dir/task-calibrations.json" ]]; then
    calibration_args+=(--task-calibrations "$source_dir/task-calibrations.json")
fi
python3 "$source_dir/build_projection.py" "$data_dir" /tmp/cvat-viewer-projection-check-$$.json "${calibration_args[@]}"
rm -- /tmp/cvat-viewer-projection-check-$$.json
backup=".point-contrast-backups/$(date +%Y%m%d-%H%M%S)-$$"
mkdir -p "$backup"
if [[ -f "$override" ]]; then cp -p -- "$override" "$backup/override.yml"; fi
if [[ -d .point-contrast ]]; then cp -a -- .point-contrast "$backup/assets"; fi
mkdir -p .point-contrast
cp -- "$source_dir/contrast.js" .point-contrast/contrast.js
cp -- "$source_dir/projection-config.js" .point-contrast/projection-config.js
cp -- "$source_dir/camera-indicator.js" .point-contrast/camera-indicator.js
for asset in ground-math.js yaw-sync.js auto-floor.js; do
    cp -- "$source_dir/$asset" ".point-contrast/$asset"
done
python3 "$source_dir/build_projection.py" "$data_dir" .point-contrast/projection.json "${calibration_args[@]}"
docker run --rm --network none --entrypoint cat "$image" /usr/share/nginx/html/index.html > .point-contrast/index.original.html
python3 - <<'PY'
from pathlib import Path
folder = Path('.point-contrast')
html = (folder / 'index.original.html').read_text()
if html.count('</body>') != 1:
    raise SystemExit('Unexpected CVAT HTML: no changes deployed.')
script = ('<script defer src="/point-contrast/projection-config.js?v=2.3.0"></script>'
          '<script defer src="/point-contrast/ground-math.js?v=2.3.0"></script>'
          '<script defer src="/point-contrast/yaw-sync.js?v=2.3.0"></script>'
          '<script defer src="/point-contrast/auto-floor.js?v=2.3.0"></script>'
          '<script defer src="/point-contrast/contrast.js?v=2.3.0"></script>'
          '<script defer src="/point-contrast/camera-indicator.js?v=2.3.0"></script>')
(folder / 'index.html').write_text(html.replace('</body>', script + '</body>'))
PY
cat > "$override" <<'YAML'
# Managed by CVAT Point Contrast v1
services:
  cvat_ui:
    volumes:
      - type: bind
        source: ./.point-contrast/index.html
        target: /usr/share/nginx/html/index.html
        read_only: true
      - type: bind
        source: ./.point-contrast/contrast.js
        target: /usr/share/nginx/html/point-contrast/contrast.js
        read_only: true
      - type: bind
        source: ./.point-contrast/projection-config.js
        target: /usr/share/nginx/html/point-contrast/projection-config.js
        read_only: true
      - type: bind
        source: ./.point-contrast/camera-indicator.js
        target: /usr/share/nginx/html/point-contrast/camera-indicator.js
        read_only: true
      - type: bind
        source: ./.point-contrast/ground-math.js
        target: /usr/share/nginx/html/point-contrast/ground-math.js
        read_only: true
      - type: bind
        source: ./.point-contrast/yaw-sync.js
        target: /usr/share/nginx/html/point-contrast/yaw-sync.js
        read_only: true
      - type: bind
        source: ./.point-contrast/auto-floor.js
        target: /usr/share/nginx/html/point-contrast/auto-floor.js
        read_only: true
      - type: bind
        source: ./.point-contrast/projection.json
        target: /usr/share/nginx/html/point-contrast/projection.json
        read_only: true
YAML
chmod 755 .point-contrast
chmod 644 .point-contrast/*
"${compose[@]}" -f "$working_dir/$override" config --quiet
"${compose[@]}" -f "$working_dir/$override" up -d --no-deps --force-recreate cvat_ui
curl --fail --silent --retry 6 --retry-delay 2 --retry-all-errors http://localhost:8080/point-contrast/contrast.js -o /dev/null
curl --fail --silent http://localhost:8080/point-contrast/projection-config.js -o /dev/null
curl --fail --silent --retry 6 --retry-delay 2 --retry-all-errors http://localhost:8080/point-contrast/camera-indicator.js -o /dev/null
curl --fail --silent http://localhost:8080/point-contrast/projection.json -o /dev/null
echo "Backup: $install_dir/$backup"
echo 'Installed. Refresh CVAT, open a 3D job, then use the single 3D Tools button at the bottom-right.' 
