"use client";

import { APP_PLATFORMS, type AppPlatform, type AppVersionRow, appVersionTotals, fmtNum } from "@mqr/shared";
import { useAppVersions } from "@/lib/reports";
import { useLang, useT } from "@/lib/i18n";
import { Card } from "./ui";

const PLATFORM: Record<AppPlatform, string> = { android: "Android", ios: "iOS" };
const STATUS: Record<AppVersionRow["status"], { ar: string; en: string; tone: string }> = {
  blocked: { ar: "متقفل", en: "Locked out", tone: "bg-danger-soft text-danger" },
  update: { ar: "محتاج تحديث", en: "Told to update", tone: "bg-accent-soft text-accent-ink" },
  ok: { ar: "أحدث نسخة", en: "Latest", tone: "bg-success-soft text-success" },
};

/**
 * `/app-versions/` (2026-12-02, as in Wassal): the clients and agents who used the app in the last
 * 30 days, per platform and build, so an old build is kept until nobody is on it. "Locked out if
 * raised to it" is how many a minBuild of that build would lock out.
 */
export function AppVersionsPage() {
  const t = useT();
  const lang = useLang();
  const report = useAppVersions();
  const n = (v: number) => fmtNum(v, lang);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">{t("إصدارات التطبيق", "App versions")}</h1>
        <p className="text-sm text-ink-2">
          {t(
            "الحسابات اللي فتحت التطبيق في آخر ٣٠ يوم، كل حساب على آخر إصدار فتح بيه. الزوار من غير حساب والإدارة مش محسوبين، ولا النسخ القديمة اللي مبتبعتش رقم إصدارها.",
            "Accounts that opened the app in the last 30 days, each on the last build it used. Guests, admins and the old builds that send no build number are not counted.",
          )}
        </p>
      </div>
      {report.isPending ? (
        <div className="h-40 animate-pulse rounded-2xl bg-surface-2" />
      ) : report.isError ? (
        <Card>{t("مقدرناش نجيب الإصدارات", "We couldn’t load the app versions")}</Card>
      ) : (
        APP_PLATFORMS.map((p) => {
          const totals = appVersionTotals(report.data.rows)[p];
          const rows = report.data.rows.filter((r) => r.platform === p);
          const policy = report.data.policy[p];
          return (
            <section key={p} className="flex flex-col gap-3" aria-labelledby={`platform-${p}`}>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 id={`platform-${p}`} className="text-lg font-semibold">
                  {PLATFORM[p]}
                </h2>
                <p className="text-xs text-ink-3">
                  {t(`أقل إصدار شغال ${policy.minBuild}، وأحدث إصدار ${policy.latestBuild}`, `Lowest working build ${policy.minBuild}, latest build ${policy.latestBuild}`)}
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label={t("نشط", "Active")} value={n(totals.users)} />
                <Stat label={t("على أحدث نسخة", "On the latest build")} value={n(totals.latest)} />
                <Stat label={t("على نسخة أقدم", "On an older build")} value={n(totals.older)} />
              </div>
              {rows.length === 0 ? (
                <p className="text-sm text-ink-3">{t("لسه محدش فتح التطبيق على المنصة دي في آخر ٣٠ يوم.", "Nobody has opened the app on this platform in the last 30 days.")}</p>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-2 text-ink-2">
                      <tr>
                        <th className="p-3 text-start font-medium">{t("الإصدار", "Build")}</th>
                        <th className="p-3 text-start font-medium">{t("الحالة", "State")}</th>
                        <th className="p-3 text-start font-medium">{t("العملاء", "Clients")}</th>
                        <th className="p-3 text-start font-medium">{t("المسؤولين", "Agents")}</th>
                        <th className="p-3 text-start font-medium">{t("الإجمالي", "Total")}</th>
                        <th className="p-3 text-start font-medium">{t("هيتقفل عليهم لو بقى أقل إصدار", "Locked out if made the lowest")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.build} className="border-t border-line">
                          <td className="p-3 font-medium tabular-nums">{r.build}</td>
                          <td className="p-3">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS[r.status].tone}`}>{t(STATUS[r.status].ar, STATUS[r.status].en)}</span>
                          </td>
                          <td className="p-3 tabular-nums">{n(r.clients)}</td>
                          <td className="p-3 tabular-nums">{n(r.agents)}</td>
                          <td className="p-3 tabular-nums">{n(r.users)}</td>
                          <td className="p-3 tabular-nums">{n(r.older)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="flex flex-col gap-1 !p-4">
      <span className="text-sm text-ink-2">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
    </Card>
  );
}
