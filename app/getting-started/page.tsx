import Link from "next/link";
import type { Metadata } from "next";
import { AppBar } from "@/app/components/app-bar";
import { PreferenceControls } from "@/app/components/ui-preferences";
import { currentUser } from "@/lib/auth";
import { requestPreferences } from "@/lib/ui-request";
import { translate } from "@/lib/ui-locale";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await requestPreferences();
  return {
    title: translate(locale, "Getting started · CampaignRepo", "Первые шаги · CampaignRepo"),
    description: translate(locale, "Create your first private campaign wiki.", "Создайте свою первую закрытую вики кампании.")
  };
}

export default async function GettingStartedPage() {
  const [{ locale }, user] = await Promise.all([requestPreferences(), currentUser()]);
  const t = (en: string, ru: string) => translate(locale, en, ru);
  const steps = [
    {
      title: t("Sign in", "Войдите в CampaignRepo"),
      body: <p className="muted">{t(
        "Ask the server administrator for an account. Change your temporary password the first time you sign in.",
        "Получите учётную запись у администратора сервера. При первом входе смените временный пароль."
      )}</p>
    },
    {
      title: t("Create a campaign", "Создайте кампанию"),
      body: <p className="muted">{t(
        "On the dashboard, expand “New campaign”. Enter a name, choose a game system and select “Create campaign”. The server creates the wiki folder automatically.",
        "В разделе «Мои кампании» раскройте «Новая кампания». Введите название, выберите игровую систему и нажмите «Создать кампанию». Сервер сам создаст папку с вики."
      )}</p>
    },
    {
      title: t("Write and link pages", "Создавайте страницы и связывайте их"),
      body: <>
        <p className="muted">{t("Start with a template and check the preview as you write.", "Выберите шаблон и проверяйте результат в окне предпросмотра.")}</p>
        <ul className="step-list">
          <li><code>{t("[[Page Name]]", "[[Название страницы]]")}</code> {t("links to a page or offers to create it.", "ведёт на страницу или предлагает создать её.")}</li>
          <li><code>{t("[[Page Name|label]]", "[[Название страницы|подпись]]")}</code> {t("changes the link text.", "задаёт текст ссылки.")}</li>
          <li>{t("Enclose GM notes between lines containing", "Для заметок мастера используйте отдельные строки")} <code>:::gm</code> {t("and", "и")} <code>:::</code>.</li>
          <li>{t("Choose the category, tags and visibility in the sidebar.", "На боковой панели выберите категорию, теги и видимость.")}</li>
        </ul>
      </>
    },
    {
      title: t("Control player access", "Настройте доступ игроков"),
      body: <>
        <p className="muted">{t(
          "Invite players from campaign administration. Their portal shows approved pages shared with players, subject to group access. GM blocks are hidden.",
          "Пригласите игроков через настройки кампании. В портале игрока видны одобренные страницы с доступом для игроков с учётом ограничений по группам. Блоки мастера скрыты."
        )}</p>
        <p className="muted">{t(
          "Check imported pages in the GM review queue before sharing them. Never give players the original folder or repository.",
          "До публикации проверьте импортированные страницы в очереди мастера. Не передавайте игрокам исходную папку или репозиторий."
        )}</p>
      </>
    },
    {
      title: t("Prepare a session", "Подготовьте сессию"),
      body: <p className="muted">{t(
        "Add maps and handouts in Media, plan sessions and track quests. Explore the timeline and relationship graph to revisit people and events.",
        "Загрузите карты и раздаточные материалы в медиатеку, наметьте сессии и задания. Вспомнить события и персонажей помогут хронология и граф связей."
      )}</p>
    },
    {
      title: t("Understand the campaign files", "Разберитесь в структуре файлов"),
      body: <>
        <p className="muted">{t(
          "Before editing files outside CampaignRepo, ask the operator to stop the server and back up both volumes.",
          "Перед изменением файлов вне CampaignRepo попросите администратора остановить сервер и сделать резервные копии обоих томов."
        )}</p>
        <ul className="step-list">
          <li><code>wiki/pages</code> — {t("one Markdown file per page with YAML metadata between", "по файлу Markdown на страницу с метаданными YAML между строками")} <code>---</code></li>
          <li><code>wiki/media</code> — {t("images, maps, PDFs and audio", "изображения, карты, PDF и аудио")}</li>
          <li><code>wiki/templates/&lt;system&gt;</code> — {t("templates for the game system", "шаблоны игровой системы")}</li>
          <li><code>wiki/imports/characters</code> — {t("character imports", "импорт персонажей")}</li>
          <li><code>wiki/search/index.json</code> — {t("portable search snapshot", "переносимый поисковый индекс")}</li>
          <li><code>wiki/campaign.yaml</code> — {t("settings, theme and categories", "настройки, тема и категории")}</li>
        </ul>
      </>
    }
  ];

  return (
    <>
      {user && !user.mustChangePassword && <AppBar search={false} admin={user.isAdmin} />}
      <main id="ux-main" tabIndex={-1} className="app-shell">
        <header className="topbar">
          <div>
            <h1>{t("Getting started", "Первые шаги")}</h1>
            <p className="muted">{t("Create your first private campaign wiki.", "Создайте свою первую закрытую вики кампании.")}</p>
          </div>
          {(!user || user.mustChangePassword) && <PreferenceControls />}
        </header>
        <ol className="steps">
          {steps.map((step, index) => (
            <li className="step panel" key={step.title}>
              <span className="step-num">{index + 1}</span>
              <div className="step-body">
                <h2>{step.title}</h2>
                {step.body}
              </div>
            </li>
          ))}
        </ol>
        <section className="band">
          {user ? <Link href="/dashboard">{t("Open dashboard", "Мои кампании")}</Link> : <Link href="/login">{t("Sign in", "Войти")}</Link>}
        </section>
      </main>
    </>
  );
}
