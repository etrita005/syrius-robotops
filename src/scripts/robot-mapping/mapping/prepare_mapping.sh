#!/bin/bash
# Run before mapping. --check only inspects state. start_mapping.sh uses --start.
set -euo pipefail

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bus=com.syriusrobotics.picasso
object=/com/syriusrobotics/picasso
unit=cosmos.nav2.perception.service
mode=${1:---prepare}

fail() {
    echo "$*" >&2
    exit 1
}

mapping_state() {
    local state
    state=$(busctl --system --auto-start=no --timeout=5 get-property \
        "$bus" "$object" "$bus" MappingState) || return 1
    [[ $state =~ ^i\ ([0-4])$ ]] || return 1
    echo "${BASH_REMATCH[1]}"
}

require_idle() {
    local state
    state=$(mapping_state) || fail "Cannot read Picasso MappingState."
    case "$state" in
        0|2|3) ;;
        1) fail "Mapping in progress. Finish and save it with stop_mapping.sh first." ;;
        *) fail "Picasso is in an exception state. Check its log before restarting." ;;
    esac
}

progress() {
    if [[ ${mapping_progress:-} == 1 ]]; then
        # Losing SSH must not interrupt a dispatched operation.
        (trap '' PIPE; printf 'STEP %s\n' "$1" >&7) 2>/dev/null || :
    fi
}

expect_rpc() {
    local expected_reply=$1 reply
    shift
    reply=$("$@") || return 1
    [[ $reply == "$expected_reply" ]]
}

# Never use a missing RPC field as proof that a device is idle. The reduced
# descriptors omit free-form data and preserve the field numbers on the wire.
rpc() {
    "$dir/grpcurl_arm" -plaintext -max-time 5 -emit-defaults -import-path /dev -proto stdin \
        -d "$3" "127.0.0.1:$1" "syriusrobotics.vrs.device.nav2.$2" | tr -d '[:space:]'
}

pivot_rpc() {
    rpc 10061 "pivot.PivotDevice/$1" '{}' <<'PROTO'
syntax = "proto3";
package syriusrobotics.vrs.device.nav2.pivot;
import "google/protobuf/empty.proto";
service PivotDevice {
    rpc IsWorking(google.protobuf.Empty) returns (Working) {}
    rpc Terminate(google.protobuf.Empty) returns (Result) {}
}
message Working { int32 error_code = 2; bool is_working = 4; }
message Result { int32 response = 2; }
PROTO
}

davinci_rpc() {
    rpc 10062 "davinci.DavinciDevice/$1" "$2" <<'PROTO'
syntax = "proto3";
package syriusrobotics.vrs.device.nav2.davinci;
import "google/protobuf/empty.proto";
service DavinciDevice {
    rpc GetActiveSessions(google.protobuf.Empty) returns (Sessions) {}
    rpc StopSession(Session) returns (Result) {}
}
message Sessions { int32 error_code = 2; bool has_active_sessions = 4; repeated uint32 session_ids = 5; }
message Session { uint32 session_id = 2; }
message Result { int32 response = 2; }
PROTO
}

picasso_rpc() {
    rpc 10064 "picasso.PicassoDevice/$1" "$2" <<'PROTO'
syntax = "proto3";
package syriusrobotics.vrs.device.nav2.picasso;
service PicassoDevice {
    rpc GetComputingStage(StageRequest) returns (Stage) {}
    rpc Terminate(Session) returns (Result) {}
}
message StageRequest { string compute_id = 2; }
message Stage { int32 state = 3; }
message Session { uint32 session_id = 2; }
message Result { int32 response = 2; }
PROTO
}

read_pivot() {
    local reply
    reply=$(pivot_rpc IsWorking) || exit 60
    case "$reply" in
        '{"errorCode":0,"isWorking":true}') working=true ;;
        '{"errorCode":0,"isWorking":false}') working=false ;;
        *) exit 60 ;;
    esac
}

read_session() {
    local reply pattern='^\{"errorCode":0,"hasActiveSessions":true,"sessionIds":\[([1-9][0-9]{0,9})\]\}$'
    reply=$(davinci_rpc GetActiveSessions '{}') || exit 60
    if [[ $reply == '{"errorCode":0,"hasActiveSessions":false,"sessionIds":[]}' ]]; then
        session=
    elif [[ $reply =~ $pattern ]] && (( BASH_REMATCH[1] <= 4294967295 )); then
        session=${BASH_REMATCH[1]}
    else
        exit 60
    fi
}

require_vrs_stopped() {
    [[ $(systemctl show -p ActiveState --value cosmos-vrs.service) == inactive ]] || exit 56
}

service_pid() {
    systemctl show -p MainPID --value "cosmos.$1.service"
}

check_processes() {
    local name
    for name in picasso pivot davinci; do
        [[ $(service_pid "$name") == "${pids[$name]}" ]] || exit 59
    done
}

# Check both controllers. MappingState and the computation stage are independent.
require_safe() {
    require_vrs_stopped
    check_processes
    [[ $(mapping_state) == "$expected" ]] || exit 56
    expect_rpc '{"state":0}' picasso_rpc GetComputingStage '{}' || exit 61
}

# A notify unit on systemd 237 can remain activating after its RPCs are ready.
restart_one() {
    local name=$1 port=$2 pid deadline
    local service="cosmos.$name.service"
    sudo -l systemctl --no-block restart "$service" >/dev/null || exit 58
    require_safe
    read_pivot
    read_session
    case "$name" in
        pivot)
            [[ $session == "$previous" ]] || exit 60
            [[ $working == true ]] || return 0 ;;
        davinci)
            [[ $working == false ]] || exit 60
            [[ -n $session ]] || return 0
            [[ $session == "$previous" ]] || exit 60 ;;
        picasso) [[ $working == false && -z $session && $expected == 4 ]] || exit 60 ;;
    esac
    progress "$name"
    sudo systemctl --no-block restart "$service" || exit 59
    deadline=$((SECONDS + 150))
    while (( SECONDS < deadline )); do
        sleep 1
        pid=$(service_pid "$name") || exit 59
        if [[ $pid =~ ^[1-9][0-9]*$ && $pid != "${pids[$name]}" ]]; then
            if [[ $name == picasso ]]; then
                [[ $(mapping_state 2>/dev/null) == 0 ]] || continue
                expected=0
            fi
            pids[$name]=$pid
            require_vrs_stopped
            prepare_device "$port" || exit 59
            require_safe
            return
        fi
    done
    exit 59
}

# ACCEPTED only acknowledges the request. Never replay a write on timeout.
release_sessions() {
    local session working previous request attempt
    require_safe
    read_session
    previous=$session
    read_pivot
    if [[ $working == true ]]; then
        progress release_pivot
        expect_rpc '{"response":1}' pivot_rpc Terminate || exit 62
        for ((attempt=0; attempt<20; attempt++)); do
            sleep 1
            read_pivot
            [[ $working == true ]] || break
        done
        if [[ $working == true ]]; then
            restart_one pivot 10061
            read_pivot
            [[ $working == false ]] || exit 60
        fi
    fi

    # StopSession cancels the current worker even if given an obsolete ID.
    require_safe
    read_pivot
    [[ $working == false ]] || exit 60
    read_session
    [[ $session == "$previous" ]] || exit 60
    if [[ -n $session ]]; then
        progress release_davinci
        request="{\"sessionId\":$session}"
        expect_rpc '{"response":1}' davinci_rpc StopSession "$request" || exit 63
        for ((attempt=0; attempt<20; attempt++)); do
            sleep 1
            read_session
            [[ -n $session ]] || break
            [[ $session == "$previous" ]] || exit 60
        done
        if [[ -n $session ]]; then
            restart_one davinci 10062
        fi
        # Only discard transient data for the just-released session.
        require_free_sessions
        require_safe
        expect_rpc '{"response":1}' picasso_rpc Terminate "$request" || exit 64
    fi
    if [[ $expected == 4 ]]; then
        restart_one picasso 10064
    fi
}

require_free_sessions() {
    read_session
    read_pivot
    [[ -z $session && $working == false ]] || exit 60
}

perception_pid() {
    systemctl show -p MainPID --value "$unit"
}

# Only consider deleted unicast data ports. Fast DDS uses even ports for discovery.
deleted_ports() {
    sudo awk '$6 ~ /^\/dev\/shm\/fastrtps_port[0-9]*[13579]$/ && $7 == "(deleted)" {
        print $6, "inode=" $5, $7
    }' "/proc/$1/maps"
}

# Type=notify stays activating on this robot. Check the new process itself.
recover_perception() {
    local old=$1 pid deadline since ports
    require_idle
    if [[ $mode == --prepare ]]; then require_safe; fi
    require_vrs_stopped
    [[ $(perception_pid) == "$old" ]] || fail "Perception PID changed. Retry."
    since=$(date '+%Y-%m-%d %H:%M:%S')
    sudo systemctl --no-block restart "$unit"
    deadline=$((SECONDS + 45))
    while (( SECONDS < deadline )); do
        sleep 1
        pid=$(perception_pid)
        if [[ $pid =~ ^[1-9][0-9]*$ && $pid != "$old" ]] &&
            journalctl -q -b --no-pager -o cat --since "$since" \
                "_SYSTEMD_UNIT=$unit" "_PID=$pid" |
                grep -E 'Preprocessor started|writer matched:' >/dev/null; then
            ports=$(deleted_ports "$pid")
            [[ -z $ports ]] || fail "Deleted ports remain on PID $pid: $ports"
            echo "Perception ready (PID $old -> $pid)." >&2
            return 0
        fi
    done

    fail "Perception not ready within 45 s. Check journalctl -u $unit."
}

device_rpc() {
    "$dir/grpcurl_arm" -plaintext -max-time 5 -proto "$dir/BaseService.proto" \
        -import-path "$dir" "127.0.0.1:$1" "syriusrobotics.vrs.common.BaseService/$2"
}

device_state() {
    device_rpc "$1" GetDeviceState |
        sed -n 's/.*"status"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p'
}

# InitDeviceRequest is only valid in INITIALIZED. Reuse active devices across runs.
prepare_device() {
    local port=$1 state deadline=$((SECONDS + 30)) requested=0
    while (( SECONDS < deadline )); do
        if state=$(device_state "$port"); then
            case "$state" in
                ACTIVE) return 0 ;;
                INITIALIZED)
                    if (( ! requested )); then
                        device_rpc "$port" InitDeviceRequest >&2 || return 1
                        requested=1
                    fi
                    ;;
                INITIALIZING) ;;
                *) echo "Port $port returned device state '$state'." >&2; return 1 ;;
            esac
        fi
        sleep 1
    done

    return 1
}

case "$mode" in
    --prepare|--start|--check) ;;
    *) fail "Usage: $0 [--check|--prepare|--start]" ;;
esac
(( $# <= 1 )) || fail "Too many arguments."

# Serialize the state check, any recovery and the D-Bus call with stop_mapping.sh.
exec 9<"$dir"
flock -n 9 || fail "Another mapping operation is running."

if [[ $mode == --check ]]; then
    state=$(mapping_state)
    pid=$(perception_pid)
    echo "MappingState=$state perception PID=$pid"
    [[ $pid =~ ^[1-9][0-9]*$ ]] || fail "Perception is not running."
    ports=$(deleted_ports "$pid")
    [[ -z $ports ]] || fail "Deleted Fast DDS data port(s): $ports"
    echo "No deleted Fast DDS data ports in perception."
    exit 0
fi

[[ -x $dir/grpcurl_arm && -f $dir/BaseService.proto ]] ||
    fail "Missing grpcurl_arm or BaseService.proto in $dir."
if [[ $mode == --prepare ]]; then
    expected=${mapping_expected:-$(mapping_state)}
    [[ $expected =~ ^[0234]$ ]] || exit 56
    declare -A pids
    for name in picasso pivot davinci; do
        pids[$name]=$(service_pid "$name") || exit 59
        [[ ${pids[$name]} =~ ^[1-9][0-9]*$ ]] || exit 59
    done
    # Do not query a computation engine before its device is initialized.
    initial=$(device_state 10064) || exit 61
    case $initial in
        ACTIVE) expect_rpc '{"state":0}' picasso_rpc GetComputingStage '{}' || exit 61 ;;
        INITIALIZED|INITIALIZING) ;;
        *) exit 61 ;;
    esac
    [[ $(mapping_state) == "$expected" ]] || exit 56
    progress stop_vrs
    sudo systemctl stop cosmos-vrs.service
    require_vrs_stopped
    check_processes
    [[ $(mapping_state) == "$expected" ]] || exit 56
    progress devices
else
    require_idle
    require_vrs_stopped
fi

# SoloRC, Pivot, DaVinci and Picasso.
for port in 10050 10061 10062 10064; do
    prepare_device "$port" || fail "Device on port $port is not ACTIVE."
done

if [[ $mode == --prepare ]]; then
    release_sessions
    progress verify
fi

pid=$(perception_pid)
[[ $pid =~ ^[1-9][0-9]*$ ]] || fail "Perception is not running. Check $unit."
ports=$(deleted_ports "$pid")
if [[ -n $ports ]]; then
    # Let Fast DDS repair transient port replacements before intervening.
    sleep 2
    ports=$(deleted_ports "$pid")
    if [[ -n $ports ]]; then
        echo "Perception still maps deleted Fast DDS data port(s): $ports" >&2
        recover_perception "$pid"
    fi
fi

if [[ $mode == --prepare ]]; then
    require_free_sessions
    require_safe
    [[ $expected != 4 ]] || exit 59
else
    require_idle
fi
require_vrs_stopped
echo "Mapping devices ready." >&2
if [[ $mode == --start ]]; then
    reply=$(sudo dbus-send --system --print-reply --dest="$bus" "$object" \
        "$bus.StartMapping")
    printf '%s\n' "$reply"
    grep -Eq '^[[:space:]]*int32[[:space:]]+200[[:space:]]*$' <<<"$reply" ||
        fail "StartMapping failed."
    [[ $(mapping_state) == 1 ]] || fail "Picasso did not enter MAPPING."
fi
