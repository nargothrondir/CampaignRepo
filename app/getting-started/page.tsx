import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Getting started · CampaignRepo",
  description: "A step-by-step guide to creating your first campaign."
};

type Step = {
  title: string;
  body: React.ReactNode;
  optional?: boolean;
};

const steps: Step[] = [
  {
    title: "Sign in to CampaignRepo",
    body: (
      <>
        <p className="muted">
          Ask the instance operator for an account. Replace your temporary password when you first sign in.
        </p>
      </>
    )
  },
  {
    title: "Create your first campaign",
    body: (
      <>
        <p className="muted">
          On the dashboard, expand <strong>New campaign</strong>. Give it a name, pick your game system, and click
          {" "}<strong>Create campaign</strong>.
          CampaignRepo creates a folder on this machine and scaffolds the full wiki structure automatically.
        </p>
      </>
    )
  },
  {
    title: "Write pages and link them",
    body: (
      <>
        <p className="muted">Create a page from a template, then use the editor&apos;s live preview:</p>
        <ul className="step-list">
          <li>Link pages with <code>[[Page Name]]</code> or <code>[[Page Name|label]]</code>. Missing links offer a one-click create.</li>
          <li>Wrap GM-only text in a <code>:::gm</code> … <code>:::</code> block — players never see it.</li>
          <li>Set <strong>visibility</strong> (GM / Players) and <strong>tags</strong> in the sidebar.</li>
        </ul>
      </>
    )
  },
  {
    title: "Control what players see",
    body: (
      <>
        <p className="muted">
          Players only see pages marked <strong>Players</strong> and <strong>Approved</strong>, with all <code>:::gm</code>
          content stripped. Import-created pages land as <strong>unapproved</strong> and wait in the GM review queue.
        </p>
        <p className="muted">
          Invite players from the campaign&apos;s Admin tab — they get a read-only portal at{" "}
          <code>/campaigns/[id]/player</code>.
        </p>
      </>
    )
  },
  {
    title: "Know the campaign layout",
    body: (
      <>
        <p className="muted">Your campaign is a folder of plain files. CampaignRepo manages:</p>
        <ul className="step-list">
          <li><code>wiki/pages</code> — one Markdown file per page</li>
          <li><code>wiki/media</code> — images, maps, PDFs, audio</li>
          <li><code>wiki/templates/&lt;system&gt;</code> — your template pack</li>
          <li><code>wiki/search/index.json</code> — portable search snapshot</li>
          <li><code>wiki/campaign.yaml</code> — campaign settings, theme, categories</li>
        </ul>
        <p className="muted">Ask the operator to stop the server and back up both volumes before editing Markdown outside the app.</p>
      </>
    )
  },
  {
    title: "Add media, sessions, and quests",
    body: (
      <>
        <p className="muted">
          Upload images and handouts in the <strong>Media</strong> tab, plan sessions in{" "}
          <strong>Sessions</strong>, track story threads in <strong>Quests</strong>, and browse the
          auto-built <strong>Timeline</strong> and <strong>Relationship graph</strong>.
        </p>
      </>
    )
  },
];

export default function GettingStartedPage() {
  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Guided walkthrough</p>
          <h1>Getting started</h1>
          <p className="muted">Create your first private campaign wiki.</p>
        </div>
        <Link className="button secondary" href="/dashboard">Go to dashboard</Link>
      </header>

      <ol className="steps">
        {steps.map((step, index) => (
          <li className="step panel" key={step.title}>
            <span className="step-num">{index + 1}</span>
            <div className="step-body">
              <h2>{step.title}{step.optional && <span className="badge muted" style={{ marginLeft: 8, fontSize: "11px", fontWeight: 400 }}>optional</span>}</h2>
              {step.body}
            </div>
          </li>
        ))}
      </ol>

      <section className="band">
        <p className="muted">
          Ready? <Link href="/dashboard">Open the dashboard</Link> or <Link href="/login">sign in</Link> to begin.
        </p>
      </section>
    </main>
  );
}
