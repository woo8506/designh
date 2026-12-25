# designh — 쿠팡 파트너스 링크인바이오 스토어

스레드(@heartily79) · 네이버 블로그(designh) · X(@sangwoo75789) 프로필에 붙여 쓸 정적 링크인바이오 스토어입니다.
빌드 과정이 없는 순수 HTML + CSS + JS라서 **이 폴더를 그대로 Vercel / GitHub Pages / Netlify에 올리면** 바로 배포됩니다.

## 폴더 구조

```
designh-store/
├── index.html          페이지 마크업 (헤더 · 추천 가로 스크롤 · 검색/카테고리 · 전체 그리드)
├── styles.css          디자인 (무채색 모노크롬 · 1px 보더 · 모바일 390px 우선)
├── app.js              렌더링 · 검색 · 카테고리 필터 · 공유 · 가로 스크롤
├── products.json       ★ 상품 데이터 (새 상품은 여기에 한 항목 추가)
├── images/             상품 썸네일 (1:1 · 800×800 JPEG, 로컬 상대경로)
├── worker/             Cloudflare Worker(클릭 카운터) 소스 사본 — 배포는 Cloudflare 대시보드에서 함
└── README.md
```

## 새 상품 올리기 (1분)

1. `images/`에 1:1 정사각형 썸네일(800×800 권장, 예: `images/new-product.jpg`)을 저장합니다.
2. `products.json` 맨 앞에 항목 하나를 추가합니다. (배열 순서가 같으면 날짜 내림차순으로 자동 정렬됩니다.)

```json
{
  "id": "new-product",
  "name": "브랜드 상품명",
  "brand": "브랜드",
  "category": "테크·충전",
  "blurb": "한 줄 설명",
  "price": 39000,
  "originalPrice": 49000,
  "priceNote": null,
  "date": "2026-12-25",
  "image": "images/new-product.jpg",
  "link": "https://link.coupang.com/a/XXXX",
  "tags": ["검색키워드1", "검색키워드2"],
  "pick": true,
  "clicks2d": 0
}
```

- `price`를 모르면 `null`로 두면 카드에 "쿠팡에서 가격 확인"으로 표시됩니다.
- `pick: true`인 상품이 상단 "추천 상품" 가로 스크롤에 노출됩니다. 추천 상품은 최근 2일간 클릭수(`clicks2d`) 많은 순 → 동점이면 최신순으로 정렬되고, `clicks2d`가 없거나 `null`이면 `0`으로 취급합니다.
- `originalPrice > price`인 할인 상품은 "추천 상품" 아래 "할인 상품" 가로 스크롤에 할인율 큰 순서(동점이면 할인 금액 → 최신순)로 자동 진열되고, 카테고리 칩의 `할인상품`으로도 모아 볼 수 있습니다.
- `date`가 가장 최신인 상품이 헤더의 **"최근 올라온 상품"** 카드에 자동으로 올라갑니다.
- `category`는 `오디오`, `테크·충전`, `홈카페·조명`, `가전·데스크`, `가방·정리` 중 하나를 쓰면 칩 순서가 고정됩니다. 새 카테고리도 그냥 추가하면 자동으로 칩이 생깁니다.
- 모든 상품 링크는 `target="_blank" rel="noopener noreferrer sponsored"`로 열립니다.

## 실시간 클릭 카운터 (Cloudflare Workers + KV)

- 상품 링크를 누르면 `POST https://designh-click-counter.woo8506.workers.dev/click?id=<상품 id>`로 클릭이 집계되고(UTC 시간 버킷 키 `c:YYYYMMDDHH:<id>`, TTL 172800초 = 48시간 뒤 자동 만료), 페이지 로드 시 `GET /counts`로 최근 48시간 클릭수를 받아 추천 상품(`pick`) 순서에 반영합니다. Worker·KV 이름은 `designh-click-counter` / `designh-clicks`, Worker 소스는 `worker/designh-click-counter.js`. 한도: 무료 KV 일일 쓰기 1,000건.

## 로컬 확인

```bash
cd designh-store
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

> `products.json`을 `fetch`로 읽으므로 `index.html`을 파일로 직접 두 번 클릭(file://)하기보다 위처럼 간단한 서버로 여는 것을 권장합니다.

## 배포

### Vercel (권장)
- **방법 A (CLI)**: `cd designh-store && npx vercel --prod`
- **방법 B (웹)**: vercel.com → Add New → Project → 이 폴더를 GitHub에 올린 뒤 Import (Framework Preset: Other, Build Command 없음, Output Directory: `.`)

### GitHub Pages
- 이 폴더를 저장소 루트(또는 `docs/`)에 올리고 Settings → Pages에서 해당 브랜치를 지정합니다.

### Netlify Drop
- app.netlify.com/drop 에 `designh-store` 폴더를 통째로 끌어다 놓습니다.

## 문의/표기

- 상단 고정 마퀴와 푸터에 공정위 대가성 문구가 들어 있습니다: "이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다."
- 상품 가격·재고는 쿠팡 기준이며 변동될 수 있습니다.
