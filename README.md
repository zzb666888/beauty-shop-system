# Beauty Shop System（示例美业 · 美业会员与店务系统）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/zzb666888/beauty-shop-system?style=social)](https://github.com/zzb666888/beauty-shop-system/stargazers)
[![GitHub issues](https://img.shields.io/github/issues/zzb666888/beauty-shop-system)](https://github.com/zzb666888/beauty-shop-system/issues)

A mobile-first PWA for beauty salons: member cards, stored-value /
session packages, orders, appointments, service notes, staff
permissions and a customer self-service portal.

- **Frontend:** Vue 3 + Vite, installable PWA (`public/manifest.json`)
- **Backend:** Supabase (Postgres + Auth). Row Level Security does the
  real permission enforcement — see `supabase_init.sql`
- **Roles:** admin (owner), staff (scoped billing/notes/appointments),
  customer (read-only own public profile)
- **Offline demo:** a fully synthetic seed ledger runs locally with no
  network, so you can try every screen before wiring a backend

## Quick start (offline demo)

```bash
npm install
cp .env.example .env.local   # keep VITE_ENABLE_LOCAL_SANDBOX=1
npm run dev
```

Demo accounts are synthetic fixtures defined in
`src/store/salonStore.js` (`SYNTHETIC_TEST_ACCOUNTS`) — local sandbox
only, never use them in production.

## Connect your own Supabase

1. Create a Supabase project.
2. Run `supabase_init.sql` in the SQL editor (creates tables, RLS
   policies and RPC functions; safe to re-run for upgrades).
3. Put your project URL and publishable/anon key in `.env.local`
   (see `.env.example`), set `VITE_ENABLE_LOCAL_SANDBOX=0`.
4. Register the owner account, then bind roles in `user_profiles`.

Never commit `.env.local` or service-role keys. The anon key is only
safe in the browser because RLS is enabled on every table.

## Tests

```bash
npm test
```

Vitest suites cover RLS permissions (via PGlite), the cloud adapter
end-to-end, and PWA/page permissions.

## Layout

```
src/components/   admin app, member detail, order drawer, VIP portal,
                  login, signature pad
src/store/        salonStore.js — state, Supabase adapter, seed data
src/utils/        helpers (phone masking, login-email normalisation)
supabase_init.sql schema + RLS + RPC
tests/            vitest suites
```

## License

MIT — see [LICENSE](LICENSE).


## 反馈与贡献
- 试用中遇到问题：欢迎提 Issue，请附输入示例、期望结果和实际结果（注意打码客户/项目信息）。
- 想要新功能：提 Issue 说明使用场景；有代码改进欢迎 PR。
- 如果这个工具帮到了你，欢迎 Star 让更多同行看到。
