#!/bin/bash
# =====================================================================
# 从 Wikidata（维基数据，公开免费）下载全日本的知名景点，保存到 data/ 文件夹
# 用法：在终端运行  bash build-spots.sh
# 想更新景点数据时，再运行一次就行（大约 1～2 分钟）
# =====================================================================
cd "$(dirname "$0")" || exit 1
mkdir -p data
UA="TABIJI-travel-map/1.0 (https://zhaotianki.github.io/guestbook/)"

TAIL='?item wdt:P17 wd:Q17 ; wdt:P625 ?loc .
  ?item rdfs:label ?ja . FILTER(lang(?ja) = "ja")
  OPTIONAL { ?item rdfs:label ?zh0 . FILTER(lang(?zh0) = "zh-hans") }
  OPTIONAL { ?item rdfs:label ?zh1 . FILTER(lang(?zh1) = "zh") }
  BIND(COALESCE(?zh0, ?zh1, "") AS ?zh)
  OPTIONAL { ?item rdfs:label ?en0 . FILTER(lang(?en0) = "en") }
  BIND(COALESCE(?en0, "") AS ?en)
  BIND(geof:latitude(?loc) AS ?lat) BIND(geof:longitude(?loc) AS ?lon)
} LIMIT 12000'

# 博物馆・美术馆
Q_museum="SELECT ?item ?ja ?zh ?en ?lat ?lon WHERE { ?item wdt:P31/wdt:P279* wd:Q33506 . $TAIL"
# 城堡・史迹
Q_castle="SELECT ?item ?ja ?zh ?en ?lat ?lon WHERE { ?item wdt:P31/wdt:P279* wd:Q23413 . $TAIL"
# 寺庙・神社（较有名的：至少有 3 种语言的维基百科条目）
Q_worship="SELECT ?item ?ja ?zh ?en ?lat ?lon WHERE { VALUES ?c { wd:Q5393308 wd:Q845945 } ?item wdt:P31 ?c ; wikibase:sitelinks ?sl . FILTER(?sl >= 3) $TAIL"
# 动物园・水族馆・游乐园・主题乐园
Q_fun="SELECT ?item ?ja ?zh ?en ?lat ?lon WHERE { VALUES ?c { wd:Q43501 wd:Q2281788 wd:Q194195 wd:Q2416723 } ?item wdt:P31 ?c . $TAIL"
# 名胜：旅游景点、温泉、展望塔、瀑布、庭园
Q_attraction="SELECT ?item ?ja ?zh ?en ?lat ?lon WHERE { VALUES ?c { wd:Q570116 wd:Q177380 wd:Q1440300 wd:Q34038 wd:Q1107656 } ?item wdt:P31 ?c ; wikibase:sitelinks ?sl . FILTER(?sl >= 2) $TAIL"

fetch () {
  local name=$1 query=$2 code n
  for try in 1 2 3; do
    code=$(curl -sS -G "https://query.wikidata.org/sparql" --data-urlencode "query=$query" \
      -H "Accept: text/csv" -A "$UA" --max-time 90 -o "data/spots-$name.csv.tmp" -w "%{http_code}")
    n=$(wc -l < "data/spots-$name.csv.tmp" 2>/dev/null | tr -d ' ')
    if [ "$code" = "200" ] && [ "${n:-0}" -gt 2 ]; then
      mv "data/spots-$name.csv.tmp" "data/spots-$name.csv"
      echo "✅ $name：$((n - 1)) 条"
      return 0
    fi
    echo "…$name 第 $try 次没成功（$code），15 秒后重试"
    sleep 15
  done
  rm -f "data/spots-$name.csv.tmp"
  echo "❌ $name 下载失败（之前的数据会保留）"
}

fetch museum "$Q_museum";         sleep 3
fetch castle "$Q_castle";         sleep 3
fetch worship "$Q_worship";       sleep 3
fetch fun "$Q_fun";               sleep 3
fetch attraction "$Q_attraction"
echo "完成！数据在 data/ 文件夹里。"
