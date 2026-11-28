import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  Shield,
  Wrench,
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { StatusChip } from '../components/StatusChip';

export const GuidePage: React.FC = () => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'owner' | 'teacher' | 'student' | 'firebase'>('owner');

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              Heinfinity English · {t('nav.howToUse')}
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold mt-1">{t('public.guideTitle')}</h1>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300 mt-1">{t('public.guideSubtitle')}</p>
          </div>
          <Link to="/" className="hq-btn-ghost text-xs">
            <ArrowLeft className="w-4 h-4" />
            {t('common.back')}
          </Link>
        </div>

        {/* Role & Checklist Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'owner', label: 'Owner (Teacher Hein)', icon: Shield },
              { id: 'teacher', label: 'Teachers & Volunteers', icon: BookOpen },
              { id: 'student', label: 'Students & Guardians', icon: GraduationCap },
              { id: 'firebase', label: 'Firebase Console Setup Checklist', icon: Wrench },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-2 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                    : 'bg-white dark:bg-[#1F1A1D] border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31]/40'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'owner' && (
          <div className="hq-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-2xl font-bold">Owner Guide — Teacher Hein (/admin)</h2>
              <StatusChip label="Full Access" tone="crimson" />
            </div>
            <ol className="space-y-4 text-sm leading-relaxed list-decimal pl-5">
              <li>
                <strong>First-Login Setup Checklist & Global Search:</strong> Follow the 7-step Setup Checklist at the top of <em>Overview</em> (School profile → Levels → Price plans → Payment methods → First class → First quiz → Invite teachers). Press <code>Ctrl+K</code> / <code>⌘K</code> (or click <strong>Search</strong> in the top bar) anytime to jump straight to any student, class, lesson, quiz, invoice, or lead.
              </li>
              <li>
                <strong>Create a Class Step-by-Step (+ New class):</strong> Open <em>Classes & Join Codes</em> and click <strong>+ New class</strong>. Complete the 6 easy steps (Basics, Schedule with Myanmar holiday skipping & interactive session preview, Teachers, Price, Copy Content/Topics, and Students CSV paste). Drafts autosave every 10 seconds with <em>Saved ✓</em>.
              </li>
              <li>
                <strong>Build Quizzes & Tests in Quiz Studio:</strong> Open <em>Assessment & Rubrics → Quizzes & Tests</em> to create Practice Quizzes (instant check, hints, unlimited tries) or Timed Tests (attempts cap, window dates, release-when-ready). Choose from 16 question types (MCQ, Multi-select, T/F/NG, Gap-fill, Drop-down, Matching, Ordering, Categorise, Word formation, Error correction, Reading & Listening sets, Short answer, Writing, Speaking, Poll, Word cloud), build via Form, Quick Paste, CSV Import/Export, or Question Bank (including <strong>Random 10</strong> and <strong>Make Version B</strong>), and print clean Student or Teacher-key PDF sheets.
              </li>
              <li>
                <strong>AI Drafts Tray & Quality Check (Teacher Hein Always Approves):</strong> Generate draft questions or paste a reading passage to draft 8 questions—every draft lands privately in the <em>AI Drafts Tray</em> (invisible to students). Review, edit, or adjust difficulty (Easier / Harder), run <strong>Quality Check</strong> to flag weak items, and approve only reviewed drafts into your Bank (all published material is owned by Teacher Hein).
              </li>
              <li>
                <strong>Question Analysis, Manual Overrides & Mastery Heat-Map:</strong> In <em>Results & Mastery</em>, inspect each question’s accuracy (items under 35% are flagged to check), override any student score with a logged reason, view each student’s weak tags (with one-click <strong>Assign practice on this tag</strong>), and export the Class Mastery Heat-Map (Unit × Skill) to CSV.
              </li>
              <li>
                <strong>Content Studio — Lessons, Unit Review Assessments &amp; Publishing Flow:</strong> Open <em>Content Studio</em> to manage every Level → Course → Unit → Lesson/Assessment in one 3-panel explorer. Start from 8 CELTA/TESOL lesson templates or 5 ready-made test blueprints, drag-and-drop blocks, use desktop shortcuts (<code>Ctrl+S</code> save snapshot, <code>Ctrl+Z</code> undo, <code>Ctrl+D</code> duplicate block, <code>/</code> quick-add block), and publish/unpublish whole units or copy a unit/course to another class (dates reset automatically).
              </li>
              <li>
                <strong>Bulk CSV / Excel / Google Sheets Import &amp; Export:</strong> Click <strong>Import</strong> in Content Studio for the 4-step wizard: (1) Download the 28-column <code>QUESTIONS</code> or 14-column <code>LESSONS</code> template (<code>.xlsx</code> or <code>.csv</code>); (2) Upload or paste from Google Sheets (or load the attached B2 Question Bank in 1 click); (3) Inspect the preview table with green ✓ / red error messages, fix rows inline, and choose how to handle duplicates (<em>Update existing / Keep both / Skip</em>); (4) Import to the Question Bank or auto-create quizzes grouped by <code>set_title</code>. Use <code>___</code> for typed blanks, <code>[[1]]</code> for drop-down blanks, <code>|</code> for alternative answers, <code>||</code> for multiple blanks, <code>=&gt;</code> for matching/categorise, and shared <code>group_id</code> for reading/listening sets.
              </li>
              <li>
                <strong>Teacher Approvals, Trusted Teachers &amp; Prerequisites:</strong> Click <strong>Approvals</strong> in Content Studio to approve or return teacher drafts with a review comment, or enable <strong>Trusted teacher</strong> so chosen teachers can publish their own drafts directly. Any item with student submissions cannot be deleted — it is safely hidden/archived so grades stay intact. You can also set prerequisites (e.g. score &ge; 70%) and override them per student in Settings.
              </li>
              <li>
                <strong>B2 Question Bank Import, Practice Hub &amp; Results Analytics (<code>/admin/results</code>):</strong> On <em>School home</em>, check the 4 Practice Pulse cards (weekly practice minutes, active practisers, average score by level, most-missed grammar point) and click <strong>Import B2 Bank (373 Qs · 70 Draft sets)</strong> to load Units 1–10 across all 7 active skills (Grammar, Vocabulary, Pronunciation, Communication, Reading, Writing, Speaking — zero empty Listening area shown to learners) as Drafts until you publish each unit. Open <em>Results &amp; Mastery</em> (<code>/admin/results</code>) for Class Overview heat-maps, Per-Quiz multi-attempt histories (showing exact different answers each try), Question Analysis with automatic <code>&lt; 30%</code> <em>Possibly faulty</em> flags, Per-Student Profiles with teacher notes, CSV export, and 1-click <strong>Assign practice on weak tag</strong>. Toggle optional nickname-only class leaderboards per class under <em>Classes</em> (OFF by default), and remove Part 7 sample data anytime with <strong>Delete Part 7 demo data</strong>.
              </li>
              <li>
                <strong>Edit ANYTHING Without Code (Manual Control) &amp; Safety Net:</strong> Open <em>Manual Control</em> to edit any record inline, use Bulk Actions, or restore deleted records from the 30-day <em>Trash</em> and <em>Version History</em>. Use <em>Comment Bank (#shortcuts)</em>, <em>Rubric Library</em>, and <strong>Preview as student</strong> (Desktop &amp; Phone) anytime.
              </li>
            </ol>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#1F1A1D] p-4 text-center">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  [ Screenshot Placeholder · 6-Step Class Wizard ]
                </div>
                <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-1">
                  Shows Steps 1–6 progress bar, session calendar preview, and live Join Code QR card.
                </p>
              </div>
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#1F1A1D] p-4 text-center">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  [ Screenshot Placeholder · Quiz Studio & AI Drafts Tray ]
                </div>
                <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-1">
                  Shows 16 question types, CSV Question Bank import, Quality Check flags, and reviewed Draft approval.
                </p>
              </div>
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#1F1A1D] p-4 text-center">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  [ Screenshot Placeholder · Class Mastery Heat-Map ]
                </div>
                <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-1">
                  Shows Unit × Skill mastery grid, Question Analysis (&lt;35% flag), and one-click practice assignment.
                </p>
              </div>
            </div>
          </div>
        )}

        {tab === 'teacher' && (
          <div className="hq-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-2xl font-bold">Teacher & Volunteer Guide (/teach)</h2>
              <StatusChip label="Assigned Classes Only" tone="gold" />
            </div>
            <ol className="space-y-4 text-sm leading-relaxed list-decimal pl-5">
              <li>
                <strong>Sign in & Use Quick Search:</strong> You automatically enter your assigned Teacher Area (<code>/teach</code>). Use the top <strong>Search</strong> button (<code>⌘K</code>) to find any assigned student, class, lesson, or quiz in seconds, or tap the <strong>Help</strong> button on any page for quick steps.
              </li>
              <li>
                <strong>Confirm Attendance in 1 Tap:</strong> Students who click <em>Join Live Class</em> are marked Present (or Late after 10 mins). Review the roster and click <strong>Confirm Attendance</strong>—for 1-on-1 hour packages, hours deduct automatically.
              </li>
              <li>
                <strong>Build Practice Quizzes, Print Worksheets & Check Mastery:</strong> Open <em>Quizzes & Tests</em> to pick questions from the Bank (or pull <em>Random 10</em>), print clean Student worksheets or Teacher Answer Keys, run Quality Check, and spot which grammar/vocabulary tags your class needs to revise next.
              </li>
              <li>
                <strong>Faster Marking with AI Draft Suggestions & #Comment Bank:</strong> Inside <em>Marking Queue</em>, open any Writing, Speaking, or Short Answer submission to review the pre-drafted score and 3-point highlights (Good point · One thing to fix · Next step). Type <code>#</code> (such as <code>#tense</code> or <code>#fluency</code>) to insert saved comments, edit as needed, and approve—or click <strong>Approve all opened</strong> once you have reviewed them.
              </li>
              <li>
                <strong>Content Studio, CSV Import &amp; Approval Workflow:</strong> Open <em>Content Studio</em> (<code>/teach</code>) to build block-based lessons and unit assessments, view or duplicate Teacher Hein’s published lessons as your own editable draft, or bulk-import questions/lessons via CSV/Excel. Submit your finished drafts as <em>Waiting for approval</em> so Teacher Hein can review and publish them (if Teacher Hein enables <strong>Trusted teacher</strong> for your account, you can publish your own drafts directly). Click <strong>Help</strong> inside the Studio anytime for shortcuts and CSV column rules.
              </li>
              <li>
                <strong>Class Results, Question Flags &amp; 1-Click Weak-Tag Practice (<code>/teach/results</code>):</strong> Open <em>Results &amp; mastery</em> (<code>/teach/results</code>) to inspect your assigned classes’ Unit × Skill heat-map, inactive students this week, per-quiz attempt breakdowns (including how many tries each student took and each answer they entered), Question Analysis (<code>&lt; 30%</code> flagged as <em>Possibly faulty</em>), and individual Student Profiles. Click <strong>Assign practice on weak tag</strong> to publish targeted practice for a whole class or a single learner in one click, or export any report to CSV.
              </li>
              <li>
                <strong>Drag-and-Drop Lessons &amp; Preview as Student:</strong> Reorder lessons with drag-and-drop or up/down arrows, and click <strong>Preview as student</strong> (Desktop or Phone) on any lesson or assessment to check the learner view before class.
              </li>
            </ol>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#1F1A1D] p-4 text-center">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  [ Screenshot Placeholder · Marking Queue with AI Draft & #Comments ]
                </div>
                <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-1">
                  Shows 3-point feedback highlights, rubric sliders, #shortcut chips, and Approve all opened button.
                </p>
              </div>
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#1F1A1D] p-4 text-center">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  [ Screenshot Placeholder · Quiz Studio & Printable Sheet ]
                </div>
                <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-1">
                  Shows Question Bank picker, Student vs Teacher PDF toggle, and Question Analysis report.
                </p>
              </div>
            </div>
          </div>
        )}

        {tab === 'student' && (
          <div className="hq-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-2xl font-bold">Student & Guardian Guide (/app)</h2>
              <StatusChip label="Private Personal Portal" tone="success" />
            </div>
            <ol className="space-y-4 text-sm leading-relaxed list-decimal pl-5">
              <li>
                <strong>Join Your Class:</strong> Enter the join code given by Teacher Hein (e.g. <code>B2-EVE-4M9P</code>) on the home page or Pending screen, then sign in with Google.
              </li>
              <li>
                <strong>Mobile Bottom Navigation & Search:</strong> On your phone, use the bottom bar (<strong>Home · Lessons · Schedule · Work · Pay</strong>) to jump anywhere in one tap. Use the top <strong>Search</strong> button to find lessons, quizzes, or invoices quickly.
              </li>
              <li>
                <strong>Practice Quizzes vs Timed Tests:</strong> Open any quiz under <em>Work</em>. Your answers autosave as you go (<em>Saved ✓</em>), and you get a clear <strong>Review before submit</strong> check for any skipped questions. In <strong>Practice mode</strong>, use hints, check answers immediately, earn Stars & XP, and tap <strong>Practise my mistakes</strong> to retry only the questions you missed!
              </li>
              <li>
                <strong>Join Live Class, Homework & Certificates:</strong> Tap <em>Join Live Class</em> inside your portal so your attendance logs automatically. Submit writing essays or speaking voice-note links, track your gradebook, and print A4 Report Cards and verifiable Completion Certificates.
              </li>
              <li>
                <strong>Interactive Step-by-Step Lessons &amp; Unit Assessments:</strong> Open published lessons under <em>Lessons</em> to read goals, flip vocabulary cards, check pronunciation stress, and launch auto-tracked practice websites. Under <em>Work</em>, complete grammar, vocabulary, pronunciation, everyday English, reading, writing, and optional speaking practice sets and timed Exam Mode tests — some lessons or tests unlock automatically once you finish the prerequisite activity (or when your teacher unlocks it for you).
              </li>
              <li>
                <strong>Practice Hub (<code>/app/practice</code>) &amp; My Results (<code>/app/results</code>):</strong> Open <strong>Practice Hub</strong> to see every published Unit with its active skills (Grammar, Vocabulary, Pronunciation, Communication, Reading, Writing, Speaking), progress bar, and 0–3 stars. Tap <strong>Practise now</strong> for 1 question per page with instant feedback and explanations after answering, <strong>Practise my mistakes</strong> to retry questions you missed, or <strong>Mixed review</strong> for a 10-question session focused on your weakest tags. Writing and Speaking practice goes straight to Teacher Hein (<em>Waiting for Teacher Hein</em>). Track your streak, XP, and badges—and if your teacher enables the optional class leaderboard, only your chosen nickname appears (never your real name or grades). Visit <strong>My Results</strong> anytime for your Unit × Skill grid, weakest 5 tags with <em>Practise this</em>, teacher comments, and a printable PDF Progress Report.
              </li>
              <li>
                <strong>Pay Tuition in MMK &amp; Page Help:</strong> Open <em>Invoices &amp; Pay</em>, choose KBZPay, WavePay, AYA Pay, CB Pay, or Bank Transfer, upload your transfer screenshot + Transaction ID, and download your official receipt once verified. Tap <strong>Help</strong> in the top bar anytime if you get stuck!
              </li>
            </ol>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#1F1A1D] p-4 text-center">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  [ Screenshot Placeholder · Student Home & Mobile Bottom Bar ]
                </div>
                <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-1">
                  Shows live Join Class button, Topics/Units lessons list, and 5-tab mobile bottom navigation.
                </p>
              </div>
              <div className="rounded-2xl border border-dashed border-[#8A1F31]/30 bg-[#FFF2EC] dark:bg-[#1F1A1D] p-4 text-center">
                <div className="text-xs font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                  [ Screenshot Placeholder · Clean Quiz Player & Practise My Mistakes ]
                </div>
                <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-1">
                  Shows 1-question-per-page progress bar, Saved ✓ autosave, review screen, and Stars/XP summary.
                </p>
              </div>
            </div>
          </div>
        )}

        {tab === 'firebase' && (
          <div className="hq-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-2xl font-bold">Firebase Console Manual Setup Checklist</h2>
              <StatusChip label="5-Minute Launch Check" tone="warning" />
            </div>
            <p className="text-sm text-[#6E6468] dark:text-neutral-300">
              Heinfinity English’s Firestore database, schema, and hardened <code>firestore.rules</code> are already deployed. Before sharing your live URL with students, confirm these quick settings in your <strong>Firebase Console</strong>:
            </p>
            <div className="space-y-3">
              {[
                {
                  title: '1. Enable Google Sign-In Provider',
                  detail: 'Firebase Console -> Authentication -> Sign-in method -> Enable Google -> Set support email to heintayzabusinessmail@gmail.com.',
                },
                {
                  title: '2. Add Authorized Domains',
                  detail: 'Authentication -> Settings -> Authorized domains -> Add your production custom domain (e.g. hq.heinfinityenglish.com) alongside your AI Studio / Cloud Run URL.',
                },
                {
                  title: '3. Review Deployed Firestore Security Rules',
                  detail: 'Firestore Database -> Rules -> Confirm the deployed rules match firestore.rules in this repository and run a quick check in the Rules Playground.',
                },
                {
                  title: '4. Configure Payment Account Numbers',
                  detail: 'Sign in as Owner -> Payments & Finance -> Payment Settings -> Enter your real KBZPay, WavePay, AYA Pay, CB Pay, and bank account numbers (never store secret API keys in the frontend).',
                },
                {
                  title: '5. Verify Practice Website Allowed Domains',
                  detail: 'Owner -> Settings & Exports -> Add the exact origin URL of your interactive practice websites (e.g. https://practice.heinfinityenglish.com) so postMessage auto-progress saves cleanly.',
                },
                {
                  title: '6. Optional: Future Automated Payment Webhooks',
                  detail: 'When ready to upgrade from manual screenshot verification to KBZPay / WavePay / 2C2P merchant APIs, store merchant secrets ONLY in server-side Cloud Functions / Express env vars—never in browser code.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex items-start gap-3"
                >
                  <CheckCircle2 className="w-5 h-5 text-[#2E8B57] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-sm">{item.title}</div>
                    <p className="text-xs text-[#6E6468] dark:text-neutral-300 mt-1 leading-relaxed">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
};
