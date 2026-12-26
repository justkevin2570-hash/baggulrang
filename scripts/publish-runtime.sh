#!/usr/bin/env bash
# 실행 폴더(runtime)를 git 가지로도 올린다. 학교 PC 는 바뀐 파일만 git 으로 받는다(common.ps1 의 Install-GitRuntime).
#   runtime       : 실행 폴더 내용 그대로. 버전마다 앞 버전에 이어지는 커밋 하나라 받는 쪽은 달라진 것만 받는다
#   runtime-info  : runtime.json 하나(어느 코드로 만들었는지 + runtime 가지의 커밋). 아주 작아 새 버전이 있는지 먼저 본다
# 실행: scripts/publish-runtime.sh <실행 폴더 ZIP 또는 폴더> <runtime.json> <올릴 git 주소>
set -euo pipefail
zip=$(realpath "$1"); info=$(realpath "$2"); url=$3
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
commit=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).commit' "$info")
export GIT_AUTHOR_NAME="github-actions[bot]" GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"
export GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL

git init -q "$work/repo"; cd "$work/repo"
git config core.autocrlf false; git config gc.auto 0; git config core.longpaths true
# 가지마다 앞 커밋(없으면 처음 만든다)
for b in runtime runtime-info; do
  if [ -n "$(git ls-remote "$url" "refs/heads/$b")" ]; then git fetch -q --depth 1 "$url" "+refs/heads/$b:refs/old/$b"; fi
done
put() { # 가지 이름, 내용 폴더
  export GIT_INDEX_FILE="$work/index-$1"
  # 폴더 안의 .gitignore 를 따르지 않고(-f), 줄 끝도 바꾸지 않는다
  git --work-tree="$2" add -A -f .
  local tree parent; tree=$(git write-tree); parent=$(git rev-parse -q --verify "refs/old/$1" || true)
  git commit-tree "$tree" ${parent:+-p "$parent"} -m "실행 폴더 ${commit:0:7}"
  unset GIT_INDEX_FILE
}
mkdir "$work/info"
if [ -d "$zip" ]; then dir=$zip; else dir="$work/rt"; mkdir "$dir"; unzip -q "$zip" -d "$dir"; fi
mkdir -p .git/info; echo "* -text -filter -ident" > .git/info/attributes
rt=$(put runtime "$dir")
node -e 'const fs=require("fs"),[,a,b,rt]=process.argv;fs.writeFileSync(b,JSON.stringify({...JSON.parse(fs.readFileSync(a,"utf8")),runtime:rt},null,2)+"\n")' "$info" "$work/info/runtime.json" "$rt"
inf=$(put runtime-info "$work/info")
# 두 가지를 한꺼번에(하나만 올라가 서로 어긋나지 않게)
git push -q --atomic "$url" "$rt:refs/heads/runtime" "$inf:refs/heads/runtime-info"
echo "올림: runtime ${rt:0:7} · runtime-info ${inf:0:7} (코드 ${commit:0:7})"
