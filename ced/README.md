# CED (Context Enrichment Docs)

dbviewer-tagger가 만든 CED를 제품별 폴더로 복사해 둔다(수동 또는 dbviewer-tagger 전송).

```
ced/<제품>/.ced-manifest.json
ced/<제품>/<제품>.md      # 목차
ced/<제품>/<키>.md        # frontmatter: product, keywords, appearsIn ["table.column"], tables, status, updated
```

운영 DB의 실제 데이터·접속 정보는 넣지 않는다. TC 맥락 열의 `db`·`ced`와의 대조는 `ced-check`, 역조회는 `refs`(프로젝트 README "CED").
