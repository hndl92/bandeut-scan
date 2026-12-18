#!/bin/sh
# sh rt.sh <시험 이름> : 빌드 + 서버 확인 + 웹 엔진과 비교 (짧게 출력)
cd /home/claude/work/native/t && sh build.sh $1 2>&1 | grep -B1 -A6 "error" | head -40
(curl -s -o /dev/null http://127.0.0.1:8767/index.html || (cd /tmp/ct/emb && setsid nohup python3 srv_apk.py >/dev/null 2>&1 &)); sleep 2
timeout 1200 python3 run.py $1 2>&1 | grep -v "agent-proxy\|appassets\|If a host\|Allowed\|Use the Read" | tail -${2:-14}
python3 -c "
import json,sys; d=json.load(open('$1_js.json')); print({k:v for k,v in d.items() if k.startswith('_')})"
