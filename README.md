# ONE PMS

간트차트 엑셀을 올리면 전체 프로젝트 현황과 프로젝트별 대시보드를 보여주는 웹 시스템입니다. 요구사항은 [docs/PRD.md](docs/PRD.md)에 있습니다.

## Vercel에 배포하기

1. Vercel에서 **Add New > Project**를 눌러 이 GitHub 레포를 가져옵니다. 설정은 그대로 두고, Environment Variables에 `SETUP_CODE`를 추가합니다. 값은 남이 짐작할 수 없는 긴 문장으로 정합니다.
2. **Deploy**를 누릅니다. 아직 데이터베이스가 없어서 화면에 안내 문구가 나오는 것이 정상입니다.
3. 프로젝트의 **Storage**에서 **Neon**(Postgres)을 만들어 이 프로젝트에 연결합니다. 지역은 Singapore를 고릅니다. `DATABASE_URL`은 자동으로 들어갑니다.
4. **Deployments**에서 가장 최근 배포를 **Redeploy**합니다.
5. 사이트를 열고 `SETUP_CODE` 값을 입력해 첫 관리자 계정을 만듭니다. 표는 자동으로 만들어집니다.

이후에는 `main`에 올릴 때마다 자동으로 배포됩니다. 미리보기 배포도 같은 데이터베이스를 쓰므로, 나누려면 Neon을 연결할 때 Preview 브랜치 만들기를 켭니다.

엑셀 파일은 4MB까지 올릴 수 있습니다. Vercel 함수가 받을 수 있는 크기가 기본 4.5MB이기 때문입니다.

## 내 PC에서 실행하기

[Node.js](https://nodejs.org) 22 또는 24를 설치하고 `start.bat`을 더블클릭합니다. 다른 환경에서는 `npm install` 후 `npm start`를 실행합니다. http://localhost:3000 에서 열리고 데이터는 `data/` 폴더에 저장됩니다. Vercel의 데이터와는 따로입니다.

## 쓰는 법

- **새 프로젝트**: "엑셀 양식 받기"로 양식을 받아 프로젝트명, 시작일, 마감일, 작업을 채우고 등록합니다. `samples/`의 예시 엑셀로 먼저 둘러볼 수 있습니다.
- **업데이트**: 프로젝트에 들어가 "지금 엑셀 받기"로 최신 파일을 받아 고친 뒤 "엑셀로 업데이트"로 올립니다. 바뀌는 내용을 확인한 다음 반영됩니다.
- **계정**: 관리자가 "계정 관리"에서 팀원을 추가합니다.

## 구조

| 위치 | 역할 |
|---|---|
| `src/xlsx.js`, `src/gantt.js` | 엑셀에서 입력값 읽기 |
| `src/schedule.js` | 일정, 진행률, 상태 계산 (엑셀 수식과 같은 규칙) |
| `src/app.js`, `src/auth.js`, `src/db.js` | API, 로그인, 저장 |
| `api/index.js`, `vercel.json` | Vercel 배포 |
| `server.js` | 내 PC에서 실행 |
| `public/` | 화면 |
| `template/` | 요약 탭을 뺀 간트차트 양식 |

`npm test`로 테스트를 실행합니다. `TEST_DATABASE_URL`에 빈 Postgres 주소를 넣으면 그 데이터베이스로 시험합니다.
