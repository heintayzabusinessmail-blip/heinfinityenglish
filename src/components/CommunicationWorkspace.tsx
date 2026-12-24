import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Pin,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Announcement,
  AnnouncementScope,
  ClassCohort,
  DirectMessage,
  MessageTemplate,
  UserProfile,
} from '../types/hq';
import {
  deleteAnnouncement,
  markAnnouncementRead,
  saveAnnouncement,
  sendDirectMessage,
} from '../services/firestoreService';
import { buildTelegramShareUrl, renderMessageTemplate } from '../data/placementBank';
import { StatusChip } from './StatusChip';
import { logStudentSaveError } from '../utils/firestoreQuotaGuard';

interface CommunicationWorkspaceProps {
  mode: 'owner' | 'teacher' | 'student' | 'guardian';
  currentUser: UserProfile;
  announcements: Announcement[];
  messages: DirectMessage[];
  templates?: MessageTemplate[];
  classes: ClassCohort[];
  students?: UserProfile[];
  isDemoSandbox: boolean;
  onDemoSaveAnnouncement?: (ann: Announcement) => void;
  onDemoDeleteAnnouncement?: (annId: string) => void;
  onDemoMarkAnnRead?: (annId: string, uid: string) => void;
  onDemoAddMessage?: (msg: DirectMessage) => void;
  onToast: (msg: string) => void;
}

export const CommunicationWorkspace: React.FC<CommunicationWorkspaceProps> = ({
  mode,
  currentUser,
  announcements,
  messages,
  templates = [],
  classes,
  students = [],
  isDemoSandbox,
  onDemoSaveAnnouncement,
  onDemoDeleteAnnouncement,
  onDemoMarkAnnRead,
  onDemoAddMessage,
  onToast,
}) => {
  const isStaff = mode === 'owner' || mode === 'teacher';
  const [subTab, setSubTab] = useState<'announcements' | 'inbox' | 'templates'>('announcements');

  // New Announcement form (Staff)
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annScope, setAnnScope] = useState<AnnouncementScope>('all');
  const [annLevelId, setAnnLevelId] = useState('B2');
  const [annClassId, setAnnClassId] = useState(classes[0]?.id || '');
  const [annStudentId, setAnnStudentId] = useState(students[0]?.uid || '');
  const [annPinned, setAnnPinned] = useState(false);

  // Direct Inbox state
  const [selectedStudentUid, setSelectedStudentUid] = useState<string>(
    mode === 'student'
      ? currentUser.uid
      : mode === 'guardian'
      ? currentUser.linkedStudentId || ''
      : students[0]?.uid || messages[0]?.studentId || ''
  );
  const [replyText, setReplyText] = useState('');

  // Templates live preview vars
  const [tplStudentId, setTplStudentId] = useState(students[0]?.uid || '');
  const [tplClassName, setTplClassName] = useState(classes[0]?.name || 'B2 Evening Group');
  const [tplAmount, setTplAmount] = useState('180,000 Ks');
  const [tplDueDate, setTplDueDate] = useState('2026-12-01');
  const [copiedId, setCopiedId] = useState('');

  const actor = { uid: currentUser.uid, email: currentUser.email, role: currentUser.role };

  const sortedAnnouncements = useMemo(
    () =>
      [...announcements].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      }),
    [announcements]
  );

  // Thread grouping by studentId
  const threadList = useMemo(() => {
    const map = new Map<string, { studentId: string; studentName: string; lastMsg?: DirectMessage; count: number }>();
    for (const st of students) {
      map.set(st.uid, { studentId: st.uid, studentName: st.displayName, count: 0 });
    }
    for (const m of messages) {
      const cur = map.get(m.studentId) || { studentId: m.studentId, studentName: m.studentName, count: 0 };
      cur.count += 1;
      if (!cur.lastMsg || m.createdAt > cur.lastMsg.createdAt) cur.lastMsg = m;
      map.set(m.studentId, cur);
    }
    return Array.from(map.values()).sort((a, b) =>
      (b.lastMsg?.createdAt || '').localeCompare(a.lastMsg?.createdAt || '')
    );
  }, [students, messages]);

  const activeThreadMessages = useMemo(
    () =>
      messages
        .filter((m) => m.studentId === selectedStudentUid)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [messages, selectedStudentUid]
  );

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    const payload = {
      title: annTitle.trim(),
      body: annBody.trim(),
      targetScope: annScope,
      targetLevelId: annScope === 'level' ? annLevelId : undefined,
      targetClassId: annScope === 'class' ? annClassId : undefined,
      targetStudentId: annScope === 'individual' ? annStudentId : undefined,
      pinned: annPinned,
      authorUid: currentUser.uid,
      authorName: currentUser.displayName,
    };
    if (isDemoSandbox) {
      onDemoSaveAnnouncement?.({
        ...payload,
        id: `ann_${Date.now()}`,
        readBy: [currentUser.uid],
        createdAt: new Date().toISOString(),
      });
    } else {
      await saveAnnouncement(payload, actor);
    }
    setAnnTitle('');
    setAnnBody('');
    setAnnPinned(false);
    onToast('Announcement published!');
  };

  const handleMarkRead = async (ann: Announcement) => {
    if (ann.readBy.includes(currentUser.uid)) return;
    if (isDemoSandbox) {
      onDemoMarkAnnRead?.(ann.id, currentUser.uid);
    } else {
      await markAnnouncementRead(ann, currentUser.uid);
    }
    onToast('Marked announcement as read.');
  };

  const handleDeleteAnn = async (annId: string) => {
    if (isDemoSandbox) {
      onDemoDeleteAnnouncement?.(annId);
    } else {
      await deleteAnnouncement(annId, actor);
    }
    onToast('Announcement removed.');
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedStudentUid || mode === 'guardian') return;
    const stProfile = students.find((s) => s.uid === selectedStudentUid) ||
      (selectedStudentUid === currentUser.uid ? currentUser : undefined);
    const matchingClass = classes.find((c) => c.studentIds.includes(selectedStudentUid));
    const teacherIds = matchingClass?.teacherIds?.length
      ? matchingClass.teacherIds
      : isStaff
      ? [currentUser.uid]
      : ['demo_owner_hein'];

    const msgInput = {
      threadId: `thread_${selectedStudentUid}`,
      studentId: selectedStudentUid,
      studentName: stProfile?.displayName || activeThreadMessages[0]?.studentName || 'Student',
      guardianUid: stProfile?.guardianUid,
      teacherIds,
      senderUid: currentUser.uid,
      senderName: currentUser.displayName,
      senderRole: currentUser.role,
      body: replyText.trim(),
    };
    if (isDemoSandbox) {
      onDemoAddMessage?.({
        ...msgInput,
        id: `msg_${Date.now()}`,
        readBy: [currentUser.uid],
        createdAt: new Date().toISOString(),
      });
      setReplyText('');
      onToast('Message sent!');
      return;
    }
    try {
      await sendDirectMessage(msgInput);
      setReplyText('');
      onToast('Message sent!');
    } catch (err) {
      logStudentSaveError(`CommunicationWorkspace.sendMessage:${selectedStudentUid}`, err);
      onToast("We couldn't send your message yet. Your text is still here — please try again in a few minutes.");
    }
  };

  const tplStudent = students.find((s) => s.uid === tplStudentId);

  const handleCopyRendered = (tplId: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(tplId);
    onToast('Copied personalized message! Ready to paste in Telegram.');
    setTimeout(() => setCopiedId(''), 2000);
  };

  return (
    <div className="space-y-5">
      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('announcements')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer ${
            subTab === 'announcements'
              ? 'bg-[#8A1F31] text-white border-[#1B1B1F]'
              : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/25'
          }`}
        >
          <Megaphone className="w-4 h-4" />
          Announcements ({announcements.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('inbox')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer ${
            subTab === 'inbox'
              ? 'bg-[#8A1F31] text-white border-[#1B1B1F]'
              : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/25'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          Direct Inbox ({messages.length})
        </button>
        {isStaff && (
          <button
            type="button"
            onClick={() => setSubTab('templates')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'templates'
                ? 'bg-[#8A1F31] text-white border-[#1B1B1F]'
                : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/25'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Telegram Templates ({templates.length})
          </button>
        )}
      </div>

      {/* ANNOUNCEMENTS TAB */}
      {subTab === 'announcements' && (
        <div className="space-y-5">
          {isStaff && (
            <form onSubmit={handlePostAnnouncement} className="hq-card p-5 space-y-3 text-xs">
              <h3 className="font-heading text-base">Post Targeted Announcement</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Announcement Title *"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  className="hq-input text-xs sm:col-span-2"
                />
                <select
                  value={annScope}
                  onChange={(e) => setAnnScope(e.target.value as AnnouncementScope)}
                  className="hq-input text-xs"
                >
                  <option value="all">Target: All School</option>
                  <option value="level">Target: Specific CEFR Level</option>
                  <option value="class">Target: Specific Class</option>
                  <option value="individual">Target: Individual Student</option>
                </select>
              </div>

              {annScope === 'level' && (
                <select value={annLevelId} onChange={(e) => setAnnLevelId(e.target.value)} className="hq-input text-xs w-auto">
                  {['A1', 'A2', 'B1', 'B1P', 'B2', 'C1'].map((l) => <option key={l} value={l}>Level {l}</option>)}
                </select>
              )}
              {annScope === 'class' && (
                <select value={annClassId} onChange={(e) => setAnnClassId(e.target.value)} className="hq-input text-xs w-auto">
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              {annScope === 'individual' && (
                <select value={annStudentId} onChange={(e) => setAnnStudentId(e.target.value)} className="hq-input text-xs w-auto">
                  {students.map((s) => <option key={s.uid} value={s.uid}>{s.displayName}</option>)}
                </select>
              )}

              <textarea
                rows={3}
                required
                placeholder="Write your announcement message..."
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                className="hq-input text-xs"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={annPinned}
                    onChange={(e) => setAnnPinned(e.target.checked)}
                    className="accent-[#8A1F31]"
                  />
                  Pin to top
                </label>
                <button type="submit" className="hq-btn-primary text-xs">
                  <Megaphone className="w-4 h-4" />
                  Publish Announcement
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {sortedAnnouncements.length === 0 ? (
              <div className="hq-card p-6 text-center text-xs text-[#6E6468]">No announcements yet.</div>
            ) : (
              sortedAnnouncements.map((ann) => {
                const hasRead = ann.readBy.includes(currentUser.uid);
                return (
                  <article
                    key={ann.id}
                    className={`hq-card p-5 space-y-2.5 ${ann.pinned ? 'border-[#8A1F31] bg-[#FFF6E0] dark:bg-[#B7791F]/15' : ''}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {ann.pinned && <Pin className="w-4 h-4 text-[#8A1F31] shrink-0" />}
                        <h4 className="font-semibold text-base">{ann.title}</h4>
                        <StatusChip
                          label={
                            ann.targetScope === 'all'
                              ? 'All School'
                              : ann.targetScope === 'level'
                              ? `Level ${ann.targetLevelId}`
                              : ann.targetScope === 'class'
                              ? 'Class'
                              : 'Personal'
                          }
                          tone="crimson"
                        />
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-[#6E6468] dark:text-neutral-400">
                          {ann.readBy.length} read
                        </span>
                        {!hasRead && mode !== 'guardian' && (
                          <button
                            type="button"
                            onClick={() => handleMarkRead(ann)}
                            className="px-2.5 py-1 rounded-lg bg-[#2E8B57] text-white font-bold cursor-pointer"
                          >
                            Mark Read
                          </button>
                        )}
                        {hasRead && <StatusChip label="Read" tone="success" />}
                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAnn(ann.id)}
                            className="p-1 text-[#C4342D] cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-[#1F1A1C] dark:text-neutral-200 whitespace-pre-wrap leading-relaxed">
                      {ann.body}
                    </p>
                    <div className="text-[11px] text-[#6E6468] dark:text-neutral-400">
                      Posted by {ann.authorName} · {ann.createdAt.slice(0, 10)}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* DIRECT INBOX TAB */}
      {subTab === 'inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {isStaff && (
            <div className="lg:col-span-4 hq-card p-4 space-y-2 max-h-[520px] overflow-y-auto">
              <div className="font-heading text-sm pb-2 border-b border-[#1B1B1F]/15">Student Threads</div>
              {threadList.map((th) => {
                const active = th.studentId === selectedStudentUid;
                return (
                  <button
                    key={th.studentId}
                    type="button"
                    onClick={() => setSelectedStudentUid(th.studentId)}
                    className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#8A1F31] text-white border-[#1B1B1F]'
                        : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/15 hover:border-[#8A1F31]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="truncate">{th.studentName}</span>
                      <span className="text-[10px] opacity-70">{th.count}</span>
                    </div>
                    {th.lastMsg && (
                      <div className="text-[11px] opacity-80 truncate mt-0.5">{th.lastMsg.body}</div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className={`${isStaff ? 'lg:col-span-8' : 'lg:col-span-12'} hq-card p-5 flex flex-col justify-between min-h-[420px] space-y-4`}>
            <div className="space-y-3 overflow-y-auto max-h-[360px] pr-1">
              {activeThreadMessages.length === 0 ? (
                <div className="text-center py-12 text-xs text-[#6E6468]">
                  No messages in this conversation yet. Say Mingalaba below!
                </div>
              ) : (
                activeThreadMessages.map((m) => {
                  const isMine = m.senderUid === currentUser.uid;
                  return (
                    <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[82%] p-3.5 rounded-2xl border text-xs space-y-1 ${
                          isMine
                            ? 'bg-[#8A1F31] text-white border-[#1B1B1F]'
                            : 'bg-[#FFF2EC] dark:bg-[#1F1A1D] border-[#1B1B1F]/20'
                        }`}
                      >
                        <div className="font-semibold text-[11px] opacity-85">
                          {m.senderName} · {m.createdAt.slice(0, 10)}
                        </div>
                        <p className="leading-relaxed whitespace-pre-wrap">{m.body}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {mode !== 'guardian' ? (
              <form onSubmit={handleSendMessage} className="flex gap-2 pt-3 border-t border-[#1B1B1F]/15">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a direct message..."
                  className="hq-input text-xs flex-1"
                />
                <button type="submit" disabled={!replyText.trim()} className="hq-btn-primary text-xs px-4">
                  <Send className="w-4 h-4" />
                  Send
                </button>
              </form>
            ) : (
              <div className="text-xs text-[#6E6468] pt-2 border-t border-[#1B1B1F]/15">
                Guardian read-only mode: you can review teacher messages above.
              </div>
            )}
          </div>
        </div>
      )}

      {/* MESSAGE TEMPLATES & TELEGRAM COPY/SHARE TAB (Staff) */}
      {subTab === 'templates' && isStaff && (
        <div className="space-y-4">
          <div className="hq-card p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="font-bold block mb-1">Preview Student ({`{name}`})</label>
              <select value={tplStudentId} onChange={(e) => setTplStudentId(e.target.value)} className="hq-input text-xs">
                {students.map((s) => <option key={s.uid} value={s.uid}>{s.displayName}</option>)}
              </select>
            </div>
            <div>
              <label className="font-bold block mb-1">Class ({`{class}`})</label>
              <input type="text" value={tplClassName} onChange={(e) => setTplClassName(e.target.value)} className="hq-input text-xs" />
            </div>
            <div>
              <label className="font-bold block mb-1">Amount ({`{amount}`})</label>
              <input type="text" value={tplAmount} onChange={(e) => setTplAmount(e.target.value)} className="hq-input text-xs" />
            </div>
            <div>
              <label className="font-bold block mb-1">Due Date ({`{dueDate}`})</label>
              <input type="date" value={tplDueDate} onChange={(e) => setTplDueDate(e.target.value)} className="hq-input text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl) => {
              const rendered = renderMessageTemplate(tpl.body, {
                name: tplStudent?.displayName || 'Aung Ko Min',
                className: tplClassName,
                amount: tplAmount,
                dueDate: tplDueDate,
                date: tplDueDate,
                time: '19:30',
              });
              return (
                <div key={tpl.id} className="hq-card p-5 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <StatusChip label={tpl.category} tone="gold" />
                    </div>
                    <h4 className="font-semibold text-sm">{tpl.title}</h4>
                    <div className="p-3 rounded-xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] text-xs whitespace-pre-wrap leading-relaxed">
                      {rendered}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleCopyRendered(tpl.id, rendered)}
                      className="hq-btn-secondary text-xs py-2"
                    >
                      {copiedId === tpl.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === tpl.id ? 'Copied!' : 'Copy Text'}
                    </button>
                    <a
                      href={buildTelegramShareUrl(rendered, tplStudent?.phoneTelegram)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hq-btn-primary text-xs py-2"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Open in Telegram
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
