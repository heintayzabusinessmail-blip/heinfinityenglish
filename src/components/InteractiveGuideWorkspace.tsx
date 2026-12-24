import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Eye,
  EyeOff,
  FileCheck,
  GraduationCap,
  HelpCircle,
  Layers,
  Lightbulb,
  MessageSquare,
  PlusCircle,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  GuideMiniCard,
  GuidePortalRole,
  GuidesSettingsDoc,
  GuideStepConfig,
  UserGuideProgress,
  UserProfile,
} from '../types/hq';
import {
  getGuidesSettings,
  saveGuidesSettings,
  saveUserGuideProgress,
} from '../services/firestoreService';
import { useTranslation } from '../i18n';

export const DEFAULT_ROLE_GUIDES: Record<GuidePortalRole, GuideStepConfig[]> = {
  student: [
    {
      id: 'stu_step_1',
      order: 1,
      iconName: 'UserCheck',
      estimatedMinutes: 1,
      tabNameEn: 'My profile',
      tabNameMy: 'ကျွန်ုပ်၏ ပရိုဖိုင်',
      titleEn: 'My profile',
      titleMy: 'ကျွန်ုပ်၏ ပရိုဖိုင် စစ်ဆေးခြင်း',
      descriptionEn:
        'Check your name, country and time zone · choose English or မြန်မာ · add a photo.',
      descriptionMy:
        'သင့်အမည်၊ နိုင်ငံနှင့် စံတော်ချိန်ကို စစ်ဆေးပါ · English သို့မဟုတ် မြန်မာ ရွေးချယ်ပါ · ဓာတ်ပုံထည့်ပါ။',
      openButtonLabelEn: 'Open My profile →',
      openButtonLabelMy: 'ကျွန်ုပ်၏ ပရိုဖိုင် ဖွင့်ရန် →',
      targetTab: 'profile',
      spotlightId: 'student-profile-card',
      spotlightTextEn:
        'Confirm your country & time zone here first, choose English or မြန်မာ, and save your profile.',
      spotlightTextMy:
        'သင့်နိုင်ငံနှင့် စံတော်ချိန်ကို ဦးစွာ အတည်ပြုပြီး ဘာသာစကား ရွေးချယ်ကာ သိမ်းဆည်းပါ။',
      miniCards: [
        {
          titleEn: 'Check name, country & time zone',
          titleMy: 'အမည်၊ နိုင်ငံနှင့် စံတော်ချိန် စစ်ပါ',
          descEn: 'Verify your display name, country flag, and local time zone so class times match your clock.',
          descMy: 'သင်တန်းချိန်များ မှန်ကန်စေရန် သင့်အမည်၊ နိုင်ငံနှင့် ဒေသစံတော်ချိန်ကို စစ်ဆေးပါ။',
        },
        {
          titleEn: 'Choose English or မြန်မာ',
          titleMy: 'English သို့မဟုတ် မြန်မာ ရွေးပါ',
          descEn: 'Switch the portal language anytime using the EN / မြန်မာ toggle at the top.',
          descMy: 'အပေါ်ဘက်ရှိ EN / မြန်မာ ခလုတ်ဖြင့် ဘာသာစကားကို အချိန်မရွေး ပြောင်းလဲနိုင်ပါသည်။',
        },
        {
          titleEn: 'Add a profile photo',
          titleMy: 'ပရိုဖိုင် ဓာတ်ပုံ ထည့်ပါ',
          descEn: 'Add a friendly photo or nickname so Teacher Hein and classmates recognise you.',
          descMy: 'ဆရာဟိန်းနှင့် အတန်းဖော်များ မှတ်မိစေရန် ဓာတ်ပုံ သို့မဟုတ် အမည်ပြောင် ထည့်သွင်းပါ။',
        },
      ],
      tipEn: 'Set your time zone first so every class time is correct for you.',
      tipMy: 'အတန်းချိန်တိုင်း သင့်ဒေသချိန်နှင့် မှန်ကန်စေရန် စံတော်ချိန်ကို ဦးစွာ သတ်မှတ်ပါ။',
    },
    {
      id: 'stu_step_2',
      order: 2,
      iconName: 'GraduationCap',
      estimatedMinutes: 1,
      tabNameEn: 'Join your class',
      tabNameMy: 'အတန်းသို့ ဝင်ရောက်ရန်',
      titleEn: 'Join your class',
      titleMy: 'သင့်အတန်းသို့ ဝင်ရောက်ခြင်း',
      descriptionEn:
        'Enter the class code or open the invite link from Teacher Hein · see your class on Home · check your level.',
      descriptionMy:
        'ဆရာဟိန်း ပေးပို့သော အတန်းကုဒ် (Join Code) ရိုက်ထည့်ပါ · Home တွင် သင့်အတန်းနှင့် Level ကို ကြည့်ပါ။',
      openButtonLabelEn: 'Open Home & Join Class →',
      openButtonLabelMy: 'ပင်မစာမျက်နှာသို့ သွားရန် →',
      targetTab: 'overview',
      spotlightId: 'student-join-class-box',
      spotlightTextEn:
        'Enter the Join Code sent by Teacher Hein here, or view your active class and CEFR level card below.',
      spotlightTextMy:
        'ဆရာဟိန်း ပေးပို့သော Join Code ကို ဤနေရာတွင် ရိုက်ထည့်ပါ သို့မဟုတ် သင့်အတန်းကတ်ကို စစ်ဆေးပါ။',
      miniCards: [
        {
          titleEn: 'Enter your class code',
          titleMy: 'အတန်းကုဒ် ရိုက်ထည့်ပါ',
          descEn: 'Type the Join Code (e.g. HEIN-B2-XXXX) or open the invite link from Teacher Hein.',
          descMy: 'ဆရာဟိန်း ပေးပို့သော Join Code ရိုက်ထည့်ပါ သို့မဟုတ် ဖိတ်ခေါ်လင့်ခ်ကို ဖွင့်ပါ။',
        },
        {
          titleEn: 'See your class on Home',
          titleMy: 'Home တွင် အတန်းကို ကြည့်ပါ',
          descEn: 'Your enrolled class cohort, weekly schedule, and teacher appear immediately on Home.',
          descMy: 'သင်တက်ရောက်နေသော အတန်း၊ အပတ်စဉ် အချိန်ဇယားနှင့် ဆရာအမည်ကို Home တွင် ချက်ချင်း မြင်ရပါမည်။',
        },
        {
          titleEn: 'Check your CEFR level',
          titleMy: 'သင့် Level ကို စစ်ဆေးပါ',
          descEn: 'Confirm your Cambridge Empower level (A1 to C1) and unlocked units.',
          descMy: 'သင်တက်ရောက်နေသော Cambridge Empower Level (A1 မှ C1) နှင့် သင်ခန်းစာများကို စစ်ဆေးပါ။',
        },
      ],
      tipEn: 'Only use the code your teacher sent you.',
      tipMy: 'ဆရာ တိုက်ရိုက်ပေးပို့သော အတန်းကုဒ်ကိုသာ အသုံးပြုပါ။',
    },
    {
      id: 'stu_step_3',
      order: 3,
      iconName: 'Video',
      estimatedMinutes: 1,
      tabNameEn: 'Join live class',
      tabNameMy: 'တိုက်ရိုက်အတန်း တက်ရန်',
      titleEn: 'Join live class',
      titleMy: 'တိုက်ရိုက် (Live) အတန်း တက်ရောက်ခြင်း',
      descriptionEn:
        'See your next class on Home · tap Join live class 15 min before (attendance is automatic) · add classes to Google Calendar.',
      descriptionMy:
        'လာမည့် အတန်းချိန်ကို Home တွင် ကြည့်ပါ · အတန်းမစမီ ၁၅ မိနစ်အလိုတွင် Join live class နှိပ်ပါ (ကျောင်းခေါ်ချိန် အလိုအလျောက် မှတ်ပါသည်)။',
      openButtonLabelEn: 'Open Home & Live Class →',
      openButtonLabelMy: 'တိုက်ရိုက်အတန်း ကြည့်ရန် →',
      targetTab: 'overview',
      spotlightId: 'student-next-class-card',
      spotlightTextEn:
        'Your next scheduled session appears here in your local time zone. Tap "Join live class" 15 minutes before start!',
      spotlightTextMy:
        'လာမည့် အတန်းချိန်ကို သင့်ဒေသစံတော်ချိန်ဖြင့် ပြသထားပါသည်။ အတန်းမစမီ ၁၅ မိနစ်အလိုတွင် Join live class နှိပ်ပါ။',
      miniCards: [
        {
          titleEn: 'See your next class on Home',
          titleMy: 'လာမည့်အတန်းချိန်ကို ကြည့်ပါ',
          descEn: 'Check the live countdown and session topic converted to your own time zone.',
          descMy: 'သင့်စံတော်ချိန်ဖြင့် ပြသထားသော လာမည့်အတန်းချိန်နှင့် သင်ခန်းစာခေါင်းစဉ်ကို ကြည့်ပါ။',
        },
        {
          titleEn: 'Tap Join live class 15 min early',
          titleMy: '၁၅ မိနစ်ကြို၍ အတန်းဝင်ပါ',
          descEn: 'Tapping Join live class automatically records your attendance as Present.',
          descMy: 'Join live class ခလုတ်နှိပ်ရုံဖြင့် ကျောင်းတက်ရောက်မှု (Present) ကို အလိုအလျောက် မှတ်တမ်းတင်ပေးပါသည်။',
        },
        {
          titleEn: 'Add to Google Calendar',
          titleMy: 'Google Calendar သို့ ထည့်ပါ',
          descEn: 'Save your class schedule to Google Calendar so you never miss a session.',
          descMy: 'အတန်းချိန် မလွတ်စေရန် Google Calendar သို့ တစ်ချက်နှိပ်၍ ထည့်သွင်းထားပါ။',
        },
      ],
      tipEn: 'Joining more than 10 minutes late is marked Late.',
      tipMy: 'အတန်းစပြီး ၁၀ မိနစ်ထက် နောက်ကျမှ ဝင်ရောက်ပါက နောက်ကျ (Late) အဖြစ် သတ်မှတ်ပါသည်။',
    },
    {
      id: 'stu_step_4',
      order: 4,
      iconName: 'BookOpen',
      estimatedMinutes: 1,
      tabNameEn: 'Lessons & practice',
      tabNameMy: 'သင်ခန်းစာနှင့် လေ့ကျင့်ခန်း',
      titleEn: 'Lessons & practice',
      titleMy: 'သင်ခန်းစာများနှင့် လေ့ကျင့်ခန်း ဖြေဆိုခြင်း',
      descriptionEn:
        'Open Lessons · do the practice after each lesson · speaking is optional, you can skip it.',
      descriptionMy:
        'သင်ခန်းစာများ (Lessons) ကို ဖွင့်ပါ · သင်ခန်းစာတစ်ခုပြီးတိုင်း လေ့ကျင့်ခန်း ဖြေဆိုပါ · Speaking မေးခွန်းများကို ချန်လှပ်နိုင်ပါသည်။',
      openButtonLabelEn: 'Open Lessons & Practice →',
      openButtonLabelMy: 'သင်ခန်းစာနှင့် လေ့ကျင့်ခန်း ဖွင့်ရန် →',
      targetTab: 'practice',
      spotlightId: 'student-practice-hub',
      spotlightTextEn:
        'Pick any unlocked lesson or practice set here. Speaking questions are optional — you can record or skip them without penalty.',
      spotlightTextMy:
        'သင်ခန်းစာနှင့် လေ့ကျင့်ခန်းများကို ဤနေရာတွင် စတင်ဖြေဆိုပါ။ Speaking မေးခွန်းများသည် Optional ဖြစ်၍ အမှတ်မလျော့ဘဲ ကျော်နိုင်ပါသည်။',
      miniCards: [
        {
          titleEn: 'Open your class lessons',
          titleMy: 'သင်ခန်းစာများကို ဖွင့်ပါ',
          descEn: 'Browse Units 1–12 in order with grammar, vocabulary, slides, and practice sets.',
          descMy: 'Unit 1 မှ 12 အထိ သင်ခန်းစာများနှင့် လေ့ကျင့်ခန်းများကို အစဉ်လိုက် လေ့လာပါ။',
        },
        {
          titleEn: 'Do practice after each lesson',
          titleMy: 'သင်ခန်းစာပြီးတိုင်း လေ့ကျင့်ပါ',
          descEn: 'Complete the 10-question practice set after each class to lock in what you learned.',
          descMy: 'အတန်းပြီးတိုင်း မေးခွန်း ၁၀ ခုပါ လေ့ကျင့်ခန်းကို ဖြေဆိုပြီး သင်ယူမှုကို ခိုင်မာစေပါ။',
        },
        {
          titleEn: 'Speaking is optional',
          titleMy: 'Speaking ကို ရွေးချယ်ဖြေဆိုနိုင်သည်',
          descEn: 'Record your voice for teacher feedback or tap Skip — skipping never lowers your % score.',
          descMy: 'အသံသွင်း၍ ဆရာ့ထံ ပေးပို့နိုင်သလို Skip နှိပ်၍လည်း ကျော်နိုင်ပါသည် (အမှတ်ရာခိုင်နှုန်း မလျော့ပါ)။',
        },
      ],
      tipEn: '10 minutes of practice after every class makes a big difference.',
      tipMy: 'အတန်းပြီးတိုင်း ၁၀ မိနစ်ခန့် လေ့ကျင့်ပေးခြင်းဖြင့် အင်္ဂလိပ်စာ စွမ်းရည် သိသာစွာ တိုးတက်လာပါမည်။',
    },
    {
      id: 'stu_step_homework',
      order: 5,
      iconName: 'ClipboardCheck',
      estimatedMinutes: 1,
      tabNameEn: 'Homework',
      tabNameMy: 'အိမ်စာ',
      titleEn: 'How homework works',
      titleMy: 'အိမ်စာ လုပ်ဆောင်ပုံနှင့် ပေးပို့ပုံ',
      descriptionEn:
        '1) Open the homework. 2) Read What to do. 3) Do the task. 4) Submit before the due time. 5) Read your teacher\'s feedback.',
      descriptionMy:
        '၁) အိမ်စာကို ဖွင့်ပါ။ ၂) လုပ်ဆောင်ရန် (What to do) ကို ဖတ်ပါ။ ၃) အိမ်စာကို လုပ်ဆောင်ပါ။ ၄) သတ်မှတ်ချိန်မတိုင်မီ ပေးပို့ပါ။ ၅) ဆရာ့အကြံပြုချက်ကို ဖတ်ရှုပါ။',
      openButtonLabelEn: 'Open Homework →',
      openButtonLabelMy: 'အိမ်စာ စာမျက်နှာ ဖွင့်ရန် →',
      targetTab: 'work',
      spotlightId: 'student-homework-workspace',
      spotlightTextEn:
        'See all homework from your class here (To do, Submitted, Marked, Overdue). Open any task to read What to do and submit your answer, photo, PDF, voice recording, or link.',
      spotlightTextMy:
        'သင့်အတန်းမှ အိမ်စာအားလုံးကို ဤနေရာတွင် ကြည့်ရှုနိုင်ပြီး လုပ်ဆောင်ရန်ညွှန်ကြားချက်ကို ဖတ်၍ စာသား၊ ဓာတ်ပုံ၊ PDF၊ အသံဖိုင် သို့မဟုတ် လင့်ခ်ဖြင့် ပေးပို့နိုင်ပါသည်။',
      miniCards: [
        {
          titleEn: '1–2) Open & read What to do',
          titleMy: '၁–၂) အိမ်စာဖွင့်ပြီး ညွှန်ကြားချက်ဖတ်ပါ',
          descEn: 'Check the steps, word limit, example answer, attached materials, and due time in your time zone.',
          descMy: 'လုပ်ဆောင်ရမည့် အဆင့်များ၊ စကားလုံးကန့်သတ်ချက်၊ နမူနာအဖြေ၊ ပူးတွဲဖိုင်များနှင့် နောက်ဆုံးပေးပို့ရမည့်အချိန်ကို စစ်ဆေးပါ။',
        },
        {
          titleEn: '3–4) Do the task & submit on time',
          titleMy: '၃–၄) လုပ်ဆောင်ပြီး အချိန်မီ ပေးပို့ပါ',
          descEn: 'Type your answer, upload a photo/PDF/audio, record your voice, or paste a link. Re-submit until due time if allowed.',
          descMy: 'အဖြေရိုက်ထည့်ခြင်း၊ ဓာတ်ပုံ/PDF/အသံဖိုင် တင်ခြင်း သို့မဟုတ် လင့်ခ်ထည့်ခြင်းဖြင့် ပေးပို့ပါ။ ခွင့်ပြုထားပါက သတ်မှတ်ချိန်မတိုင်မီ ပြန်လည်ပြင်ဆင် ပေးပို့နိုင်ပါသည်။',
        },
        {
          titleEn: '5) Read your teacher\'s feedback',
          titleMy: '၅) ဆရာ့အကြံပြုချက်ကို ဖတ်ရှုပါ',
          descEn: 'Open marked homework to see your score, rubric, corrections, and teacher comments, then tap Mark as read.',
          descMy: 'အမှတ်ခြစ်ပြီးသော အိမ်စာတွင် ရမှတ်၊ ပြင်ဆင်ချက်များနှင့် ဆရာ့မှတ်ချက်ကို ဖတ်ရှုပြီး ဖတ်ပြီးကြောင်း မှတ်သားပါ။',
        },
      ],
      tipEn: 'Looking for auto-marked lesson quizzes? Open Practice & Quizzes from the sidebar.',
      tipMy: 'အလိုအလျောက် အမှတ်ခြစ်ပေးသော Quiz များကို ရှာနေပါက ဘေးဘားရှိ လေ့ကျင့်ခန်းနှင့် Quiz များ (Practice & Quizzes) သို့ သွားပါ။',
    },
    {
      id: 'stu_step_5',
      order: 6,
      iconName: 'Award',
      estimatedMinutes: 1,
      tabNameEn: 'Results & feedback',
      tabNameMy: 'ရလဒ်နှင့် ဆရာ့မှတ်ချက်',
      titleEn: 'Results & feedback',
      titleMy: 'ရမှတ်များနှင့် ဆရာ့အကြံပြုချက် ကြည့်ရှုခြင်း',
      descriptionEn:
        'Check your scores and skills · read teacher feedback on writing · practise your weakest lessons again.',
      descriptionMy:
        'သင့်ရမှတ်နှင့် ဘာသာရပ်စွမ်းရည်များကို စစ်ဆေးပါ · Writing အတွက် ဆရာ့မှတ်ချက်ကို ဖတ်ပါ · အားနည်းသော သင်ခန်းစာများကို ပြန်လေ့ကျင့်ပါ။',
      openButtonLabelEn: 'Open Results & Feedback →',
      openButtonLabelMy: 'ရလဒ်နှင့် မှတ်ချက်များ ဖွင့်ရန် →',
      targetTab: 'grades',
      spotlightId: 'student-grades-panel',
      spotlightTextEn:
        'View your skill breakdown, read Teacher Hein’s feedback on your writing/speaking, and retry any weak practice set.',
      spotlightTextMy:
        'ဘာသာရပ်အလိုက် ရမှတ်များ၊ ဆရာဟိန်း၏ Writing/Speaking သုံးသပ်ချက်များကို ကြည့်ရှုပြီး ပြန်လည်လေ့ကျင့်ပါ။',
      miniCards: [
        {
          titleEn: 'Check your scores & skills',
          titleMy: 'ရမှတ်နှင့် စွမ်းရည်များကို စစ်ပါ',
          descEn: 'See your accuracy across Grammar, Vocabulary, Pronunciation, Reading, Listening, and Writing.',
          descMy: 'Grammar, Vocabulary, Pronunciation, Reading, Listening နှင့် Writing စွမ်းရည်များကို စစ်ဆေးပါ။',
        },
        {
          titleEn: 'Read teacher feedback',
          titleMy: 'ဆရာ့မှတ်ချက်များကို ဖတ်ရှုပါ',
          descEn: 'Review rubric scores and personalized notes from your teacher on writing and speaking tasks.',
          descMy: 'Writing နှင့် Speaking လေ့ကျင့်ခန်းများအတွက် ဆရာပေးပို့သော အသေးစိတ် အကြံပြုချက်များကို ဖတ်ရှုပါ။',
        },
        {
          titleEn: 'Practise weak lessons again',
          titleMy: 'အားနည်းသော သင်ခန်းစာများ ပြန်လေ့ကျင့်ပါ',
          descEn: 'Retry any practice set below 60% to boost your mastery and earn 3 stars.',
          descMy: '၆၀% အောက် ရရှိထားသော လေ့ကျင့်ခန်းများကို ပြန်လည်ဖြေဆိုပြီး ကြယ် ၃ ပွင့် ရယူပါ။',
        },
      ],
      tipEn: 'Try again — your best score is kept.',
      tipMy: 'ထပ်မံကြိုးစားကြည့်ပါ — သင်ရရှိသော အမြင့်ဆုံးရမှတ် (Best Score) ကိုသာ သိမ်းဆည်းပေးပါသည်။',
    },
    {
      id: 'stu_step_6',
      order: 7,
      iconName: 'CreditCard',
      estimatedMinutes: 1,
      tabNameEn: 'Fees & receipts',
      tabNameMy: 'သင်တန်းကြေးနှင့် ပြေစာ',
      titleEn: 'Fees & receipts',
      titleMy: 'သင်တန်းကြေး ပေးသွင်းခြင်းနှင့် ပြေစာ ထုတ်ယူခြင်း',
      descriptionEn:
        'See your invoices · Pay / Upload proof · download your receipt.',
      descriptionMy:
        'သင်တန်းကြေး တောင်းခံလွှာများကို ကြည့်ပါ · ငွေလွှဲပြေစာ (Screenshot) တင်ပါ · အတည်ပြုပြီးသော ပြေစာကို ဒေါင်းလုဒ်ဆွဲပါ။',
      openButtonLabelEn: 'Open Fees & Receipts →',
      openButtonLabelMy: 'သင်တန်းကြေးနှင့် ပြေစာ ဖွင့်ရန် →',
      targetTab: 'fees',
      spotlightId: 'student-fees-panel',
      spotlightTextEn:
        'Check open invoices here, upload your KBZPay / WavePay / bank screenshot, and download your official receipt.',
      spotlightTextMy:
        'ပေးသွင်းရန်ရှိသော သင်တန်းကြေးများကို စစ်ဆေးပြီး ငွေလွှဲ Screenshot တင်ကာ ပြေစာ ထုတ်ယူနိုင်ပါသည်။',
      miniCards: [
        {
          titleEn: 'See your invoices',
          titleMy: 'သင်တန်းကြေး တောင်းခံလွှာ ကြည့်ပါ',
          descEn: 'View due dates, billing amounts, and payment account details (KBZPay, WavePay, Bank).',
          descMy: 'ပေးသွင်းရမည့် ရက်စွဲ၊ ပမာဏနှင့် ငွေလွှဲရမည့် အကောင့်အချက်အလက်များကို ကြည့်ရှုပါ။',
        },
        {
          titleEn: 'Pay & upload payment proof',
          titleMy: 'ငွေလွှဲ Screenshot တင်ပါ',
          descEn: 'Upload your transaction screenshot and enter the last 6 digits of your reference ID.',
          descMy: 'ငွေလွှဲပြီးကြောင်း Screenshot နှင့် လုပ်ငန်းစဉ်အမှတ် (နောက်ဆုံး ၆ လုံး) ကို ထည့်သွင်းပေးပို့ပါ။',
        },
        {
          titleEn: 'Download your official receipt',
          titleMy: 'တရားဝင် ပြေစာ ဒေါင်းလုဒ်ဆွဲပါ',
          descEn: 'Once approved, download or print your official Heinfinity English payment receipt anytime.',
          descMy: 'အတည်ပြုပြီးပါက Heinfinity English ၏ တရားဝင် ငွေလက်ခံပြေစာကို ဒေါင်းလုဒ်ဆွဲ၍ သိမ်းဆည်းနိုင်ပါသည်။',
        },
      ],
      tipEn: 'Upload a clear screenshot of your payment so I can confirm it fast.',
      tipMy: 'အမြန်ဆုံး အတည်ပြုပေးနိုင်ရန် ငွေလွှဲပြေစာ Screenshot ကို ကြည်လင်ပြတ်သားစွာ တင်ပေးပါ။',
    },
  ],
  teacher: [
    {
      id: 'tch_step_1',
      order: 1,
      iconName: 'UserCheck',
      estimatedMinutes: 1,
      tabNameEn: 'My teacher profile',
      tabNameMy: 'ဆရာ ပရိုဖိုင်',
      titleEn: 'My teacher profile',
      titleMy: 'ကျွန်ုပ်၏ ဆရာပရိုဖိုင် ပြင်ဆင်ခြင်း',
      descriptionEn:
        'Photo, bio, levels, trial availability.',
      descriptionMy:
        'ဓာတ်ပုံ၊ မိတ်ဆက်အကျဉ်း (Bio)၊ သင်ကြားသော Level များနှင့် အစမ်းသင်တန်း အချိန်များ သတ်မှတ်ပါ။',
      openButtonLabelEn: 'Open Teacher Profile →',
      openButtonLabelMy: 'ဆရာပရိုဖိုင် ဖွင့်ရန် →',
      targetTab: 'attendance',
      spotlightId: 'teacher-profile-card',
      spotlightTextEn:
        'Keep your teacher bio, photo, credentials, and time zone updated for your students.',
      spotlightTextMy:
        'ကျောင်းသားများ မြင်တွေ့ရမည့် သင်၏ မိတ်ဆက်၊ ဓာတ်ပုံနှင့် စံတော်ချိန်ကို အမြဲ ပြည့်စုံအောင် ထားရှိပါ။',
      miniCards: [
        {
          titleEn: 'Add photo & friendly bio',
          titleMy: 'ဓာတ်ပုံနှင့် မိတ်ဆက် ထည့်ပါ',
          descEn: 'Write a clear, welcoming bio and teaching title for enrolled and prospective students.',
          descMy: 'ကျောင်းသားများအတွက် ရင်းနှီးနွေးထွေးသော မိတ်ဆက်စာသားနှင့် ဓာတ်ပုံကို ထည့်သွင်းပါ။',
        },
        {
          titleEn: 'Set your teaching levels',
          titleMy: 'သင်ကြားသော Level များ သတ်မှတ်ပါ',
          descEn: 'List your qualifications (CELTA, TESOL, IELTS) and CEFR levels taught.',
          descMy: 'သင်ကြားပေးနေသော CEFR Level များနှင့် အရည်အချင်း လက်မှတ်များကို ဖော်ပြပါ။',
        },
        {
          titleEn: 'Update trial availability',
          titleMy: 'အစမ်းသင်တန်း အချိန်များ ရွေးပါ',
          descEn: 'Keep your available trial times accurate in your local time zone.',
          descMy: 'အစမ်းသင်တန်း (Trial) လက်ခံနိုင်သော အချိန်များကို သင့်စံတော်ချိန်အတိုင်း သတ်မှတ်ပါ။',
        },
      ],
      tipEn: 'Students see this card, so keep it friendly and up to date.',
      tipMy: 'ကျောင်းသားများ ဤကတ်ကို မြင်တွေ့ရမည်ဖြစ်သဖြင့် အမြဲ ရင်းနှီးပြီး ပြည့်စုံအောင် ထားပေးပါ။',
    },
    {
      id: 'tch_step_2',
      order: 2,
      iconName: 'Calendar',
      estimatedMinutes: 1,
      tabNameEn: "Today's schedule",
      tabNameMy: 'ယနေ့ အချိန်ဇယား',
      titleEn: "Today's schedule",
      titleMy: 'ယနေ့နှင့် လာမည့် အတန်းချိန်များ',
      descriptionEn:
        "See today's and upcoming sessions in your time zone · Join class · add to calendar.",
      descriptionMy:
        'ယနေ့နှင့် လာမည့် အတန်းချိန်များကို သင့်စံတော်ချိန်ဖြင့် ကြည့်ပါ · Join class နှိပ်ပါ · Calendar ထဲ ထည့်ပါ။',
      openButtonLabelEn: "Open Today's Schedule →",
      openButtonLabelMy: 'အတန်းအချိန်ဇယား ဖွင့်ရန် →',
      targetTab: 'attendance',
      spotlightId: 'teacher-schedule-panel',
      spotlightTextEn:
        'Select your class and session here to see the time in your time zone and launch the live meeting link.',
      spotlightTextMy:
        'သင့်အတန်းနှင့် စာသင်ချိန်ကို ရွေးချယ်ပြီး တိုက်ရိုက်အတန်း (Join class) သို့ ဝင်ရောက်နိုင်ပါသည်။',
      miniCards: [
        {
          titleEn: 'View sessions in your time zone',
          titleMy: 'သင့်စံတော်ချိန်ဖြင့် အတန်းကြည့်ပါ',
          descEn: 'Every session automatically shows your local time alongside Myanmar time (MMT).',
          descMy: 'စာသင်ချိန်တိုင်းကို မြန်မာစံတော်ချိန်နှင့်အတူ သင့်ဒေသစံတော်ချိန်ဖြင့်ပါ ပြသပေးပါသည်။',
        },
        {
          titleEn: 'Launch Join class link',
          titleMy: 'Join class ဖြင့် အတန်းဖွင့်ပါ',
          descEn: 'Open the Zoom / Google Meet class link directly from the session bar.',
          descMy: 'သင်တန်းချိန်ကတ်မှတစ်ဆင့် Zoom / Google Meet လင့်ခ်ကို တိုက်ရိုက် ဖွင့်နိုင်ပါသည်။',
        },
        {
          titleEn: 'Sync to your calendar',
          titleMy: 'Calendar သို့ ထည့်သွင်းပါ',
          descEn: 'Keep track of all assigned group cohorts and 1-on-1 private sessions.',
          descMy: 'Group အတန်းများနှင့် 1-on-1 အတန်းချိန်အားလုံးကို လွယ်ကူစွာ စီမံခန့်ခွဲပါ။',
        },
      ],
      tipEn: 'Open the class 5 minutes early.',
      tipMy: 'ကျောင်းသားများ အဆင်သင့်ဝင်ရောက်နိုင်ရန် အတန်းကို ၅ မိနစ် ကြိုတင်ဖွင့်ပေးပါ။',
    },
    {
      id: 'tch_step_3',
      order: 3,
      iconName: 'ClipboardCheck',
      estimatedMinutes: 1,
      tabNameEn: 'Attendance',
      tabNameMy: 'ကျောင်းခေါ်ချိန်',
      titleEn: 'Attendance',
      titleMy: 'ကျောင်းတက်ရောက်မှု အတည်ပြုခြင်း',
      descriptionEn:
        'Auto check-in from students · override Present/Late/Absent/Excused · confirm after class.',
      descriptionMy:
        'ကျောင်းသားများ အလိုအလျောက် Check-in ဝင်ထားမှုကို စစ်ဆေးပါ · Present/Late/Absent/Excused ပြင်ဆင်ပြီး အတည်ပြုပါ။',
      openButtonLabelEn: 'Open Attendance →',
      openButtonLabelMy: 'ကျောင်းခေါ်ချိန် စာမျက်နှာ ဖွင့်ရန် →',
      targetTab: 'attendance',
      spotlightId: 'teacher-attendance-roster',
      spotlightTextEn:
        'Review student auto check-ins here, adjust Present / Late / Absent / Excused if needed, and click Confirm Attendance.',
      spotlightTextMy:
        'ကျောင်းသားများ၏ တက်ရောက်မှုစာရင်းကို စစ်ဆေးပြီး Confirm Attendance နှိပ်၍ အတည်ပြုပေးပါ။',
      miniCards: [
        {
          titleEn: 'Review auto check-ins',
          titleMy: 'Auto check-in များကို စစ်ပါ',
          descEn: 'Students who tap Join live class are automatically marked Present or Late.',
          descMy: 'Join live class နှိပ်၍ ဝင်ရောက်သော ကျောင်းသားများကို Present သို့မဟုတ် Late အလိုအလျောက် မှတ်ထားပေးပါသည်။',
        },
        {
          titleEn: 'Override status with reason',
          titleMy: 'လိုအပ်ပါက ပြင်ဆင်သတ်မှတ်ပါ',
          descEn: 'Change any student to Present, Late, Absent, or Excused and add a short note.',
          descMy: 'Present, Late, Absent သို့မဟုတ် Excused သို့ ပြောင်းလဲနိုင်ပြီး အကြောင်းပြချက် မှတ်ချက်ရေးနိုင်ပါသည်။',
        },
        {
          titleEn: 'Confirm after class',
          titleMy: 'အတန်းပြီးတိုင်း အတည်ပြုပါ',
          descEn: 'Click Confirm Attendance so student attendance % and payroll hours update.',
          descMy: 'ကျောင်းသားတက်ရောက်မှု ရာခိုင်နှုန်းနှင့် စာသင်ချိန် မှန်ကန်စေရန် အတန်းပြီးတိုင်း အတည်ပြုပါ။',
        },
      ],
      tipEn: 'Confirm attendance on the same day.',
      tipMy: 'စာသင်ကြားသည့် နေ့တွင်းချင်း ကျောင်းခေါ်ချိန်ကို အတည်ပြုပေးပါ။',
    },
    {
      id: 'tch_step_4',
      order: 4,
      iconName: 'Layers',
      estimatedMinutes: 1,
      tabNameEn: 'Lessons & plan',
      tabNameMy: 'သင်ခန်းစာ အစီအစဉ်',
      titleEn: 'Lessons & plan',
      titleMy: 'သင်ခန်းစာများနှင့် လေ့ကျင့်ခန်း သတ်မှတ်ခြင်း',
      descriptionEn:
        'Set or change the lesson for each session · flexible plan · release practice.',
      descriptionMy:
        'စာသင်ချိန်တစ်ခုချင်းစီအတွက် သင်ခန်းစာ ရွေးချယ်ပြောင်းလဲပါ · လေ့ကျင့်ခန်းများကို ကျောင်းသားများထံ ဖွင့်ပေးပါ။',
      openButtonLabelEn: 'Open Lessons & Plan →',
      openButtonLabelMy: 'သင်ခန်းစာ အစီအစဉ် ဖွင့်ရန် →',
      targetTab: 'lessons',
      spotlightId: 'teacher-lessons-panel',
      spotlightTextEn:
        'Manage lesson resources, swap session lessons on flexible schedules, and release practice sets to your class.',
      spotlightTextMy:
        'သင်ခန်းစာများ စီစဉ်ခြင်းနှင့် အတန်းအတွက် လေ့ကျင့်ခန်း ဖွင့်ပေးခြင်းကို ဤနေရာတွင် ပြုလုပ်ပါ။',
      miniCards: [
        {
          titleEn: 'Set lesson for each session',
          titleMy: 'အတန်းချိန်အလိုက် သင်ခန်းစာ သတ်မှတ်ပါ',
          descEn: 'Follow Cambridge Empower order or pick any A1–C1 lesson on a flexible plan.',
          descMy: 'Empower အစဉ်လိုက် သို့မဟုတ် 1-on-1 အတန်းများအတွက် သင့်တော်ရာ သင်ခန်းစာကို ရွေးချယ်သတ်မှတ်ပါ။',
        },
        {
          titleEn: 'Share slides & worksheets',
          titleMy: 'သင်ထောက်ကူများ မျှဝေပါ',
          descEn: 'Publish slides, PDF worksheets, or lesson notes for your class cohort.',
          descMy: 'အတန်းအတွက် Slides, PDF လေ့ကျင့်ခန်းနှင့် မှတ်စုများကို တင်ပေးနိုင်ပါသည်။',
        },
        {
          titleEn: 'Release practice after class',
          titleMy: 'အတန်းပြီးလျှင် လေ့ကျင့်ခန်း ဖွင့်ပေးပါ',
          descEn: 'Set practice sets to Open now or Follow schedule so students practise right away.',
          descMy: 'ကျောင်းသားများ ချက်ချင်းလေ့ကျင့်နိုင်ရန် Practice Set ကို Open now သို့မဟုတ် အချိန်ဇယားအလိုက် ဖွင့်ပေးပါ။',
        },
      ],
      tipEn: "Assign the practice right after class while it's fresh.",
      tipMy: 'ကျောင်းသားများ သင်ယူထားသည်များ မမေ့မီ အတန်းပြီးချင်း လေ့ကျင့်ခန်း တာဝန်ပေးပါ။',
    },
    {
      id: 'tch_step_homework',
      order: 5,
      iconName: 'ClipboardCheck',
      estimatedMinutes: 1,
      tabNameEn: 'Homework',
      tabNameMy: 'အိမ်စာ',
      titleEn: 'How to set homework',
      titleMy: 'အိမ်စာ သတ်မှတ်ခြင်းနှင့် အမှတ်ခြစ်ခြင်း',
      descriptionEn:
        '1) Choose class and lesson. 2) Write clear steps. 3) Add materials. 4) Set deadline. 5) Publish. 6) Mark and give feedback.',
      descriptionMy:
        '၁) အတန်းနှင့် သင်ခန်းစာ ရွေးပါ။ ၂) ရှင်းလင်းသော အဆင့်များ ရေးပါ။ ၃) သင်ထောက်ကူဖိုင်များ ထည့်ပါ။ ၄) နောက်ဆုံးရက် သတ်မှတ်ပါ။ ၅) ထုတ်ဝေပါ။ ၆) အမှတ်ခြစ်ပြီး မှတ်ချက်ပေးပါ။',
      openButtonLabelEn: 'Open Homework →',
      openButtonLabelMy: 'အိမ်စာ စာမျက်နှာ ဖွင့်ရန် →',
      targetTab: 'homework',
      spotlightId: 'teacher-homework-workspace',
      spotlightTextEn:
        'Create class homework with clear What to do steps, track who submitted, remind students who haven\'t submitted, and return marked feedback.',
      spotlightTextMy:
        'အတန်းအိမ်စာများ ဖန်တီးခြင်း၊ ပေးပို့ပြီးသူ/မပေးပို့သေးသူ စစ်ဆေးခြင်း၊ သတိပေးစာပို့ခြင်းနှင့် အမှတ်ခြစ်၍ ပြန်လည်ပေးပို့ခြင်းများကို ဤနေရာတွင် ပြုလုပ်ပါ။',
      miniCards: [
        {
          titleEn: '1–3) Class, clear steps & materials',
          titleMy: '၁–၃) အတန်း၊ ညွှန်ကြားချက်နှင့် ဖိုင်များ',
          descEn: 'Choose the class, lesson/session, or specific students, write clear What to do steps, and attach PDFs, slides, audio, or a linked quiz.',
          descMy: 'အတန်း၊ သင်ခန်းစာ သို့မဟုတ် သီးသန့်ကျောင်းသားများကို ရွေးပြီး လုပ်ဆောင်ရမည့် အဆင့်များနှင့် ပူးတွဲဖိုင်များ ထည့်သွင်းပါ။',
        },
        {
          titleEn: '4–5) Set deadline & publish',
          titleMy: '၄–၅) နောက်ဆုံးချိန် သတ်မှတ်ပြီး ထုတ်ဝေပါ',
          descEn: 'Set the due date/time, optional release date, and re-submit rules. Published homework appears live in the Student Portal.',
          descMy: 'နောက်ဆုံးပေးပို့ရမည့် ရက်စွဲ/အချိန်နှင့် ပြန်လည်ပေးပို့ခွင့်ကို သတ်မှတ်ပြီး ထုတ်ဝေလိုက်ပါက ကျောင်းသားပေါ်တယ်တွင် ချက်ချင်း ပေါ်လာပါမည်။',
        },
        {
          titleEn: '6) Remind, mark & return feedback',
          titleMy: '၆) သတိပေးပြီး အမှတ်ခြစ် ပြန်ပို့ပါ',
          descEn: 'Send one-tap reminders to students who haven\'t submitted, then score, add comments or voice feedback, and return to the student.',
          descMy: 'မပေးပို့သေးသူများထံ သတိပေးစာ ပို့နိုင်ပြီး ပေးပို့လာသော အိမ်စာများကို အမှတ်ပေးကာ စာသား သို့မဟုတ် အသံမှတ်ချက်ဖြင့် ပြန်လည်ပေးပို့ပါ။',
        },
      ],
      tipEn: 'Quizzes stay managed in Content Studio — you can still link any quiz here as a homework task.',
      tipMy: 'Quiz များကို Content Studio တွင်သာ စီမံခန့်ခွဲပြီး လိုအပ်ပါက ဤနေရာတွင် အိမ်စာအဖြစ် ချိတ်ဆက်ပေးနိုင်ပါသည်။',
    },
    {
      id: 'tch_step_5',
      order: 6,
      iconName: 'FileCheck',
      estimatedMinutes: 1,
      tabNameEn: 'Marking Queue',
      tabNameMy: 'အမှတ်ခြစ်ရန် စာရင်း',
      titleEn: 'Marking Queue',
      titleMy: 'Writing နှင့် Speaking အမှတ်ခြစ်ပေးခြင်း',
      descriptionEn:
        'Mark writing and optional speaking with the rubric · use comment bank · results go to students.',
      descriptionMy:
        'Rubric စနစ်ဖြင့် Writing နှင့် Speaking အမှတ်ပေးပါ · Comment Bank သုံး၍ မှတ်ချက်ပေးပြီး ကျောင်းသားထံ ရလဒ်ပို့ပါ။',
      openButtonLabelEn: 'Open Marking Queue →',
      openButtonLabelMy: 'အမှတ်ခြစ်ရန် စာရင်း ဖွင့်ရန် →',
      targetTab: 'marking_queue',
      spotlightId: 'teacher-marking-queue',
      spotlightTextEn:
        'Grade student writing & speaking submissions here using CEFR rubrics and reusable comment shortcuts.',
      spotlightTextMy:
        'ကျောင်းသားများ ပေးပို့ထားသော Writing နှင့် Speaking များကို Rubric ဖြင့် အမှတ်ပေးပြီး မှတ်ချက်ရေးပေးပါ။',
      miniCards: [
        {
          titleEn: 'Score with CEFR rubric',
          titleMy: 'CEFR Rubric ဖြင့် အမှတ်ပေးပါ',
          descEn: 'Evaluate writing and optional speaking criteria clearly and consistently.',
          descMy: 'Writing နှင့် Speaking စံနှုန်းများအတိုင်း တိကျမှန်ကန်စွာ အမှတ်ပေးပါ။',
        },
        {
          titleEn: 'Use the comment bank',
          titleMy: 'Comment Bank အသုံးပြုပါ',
          descEn: 'Insert common feedback snippets quickly, then tailor a personal note.',
          descMy: 'အသင့်ရှိသော မှတ်ချက်နမူနာများကို အမြန်ထည့်သွင်းပြီး လိုအပ်သလို ဖြည့်စွက်ရေးသားပါ။',
        },
        {
          titleEn: 'Release results to students',
          titleMy: 'ကျောင်းသားထံ ရလဒ်ပေးပို့ပါ',
          descEn: 'Approved scores and feedback appear immediately in the student portal and gradebook.',
          descMy: 'အတည်ပြုလိုက်သော ရမှတ်နှင့် မှတ်ချက်များသည် ကျောင်းသားပေါ်တယ်တွင် ချက်ချင်း ပေါ်လာပါမည်။',
        },
      ],
      tipEn: 'Short, specific feedback works best: one strength, one thing to fix.',
      tipMy: 'တိုတိုနှင့် တိကျသော မှတ်ချက်က အထိရောက်ဆုံးဖြစ်သည် — အားသာချက် တစ်ချက်နှင့် ပြင်ဆင်ရန် တစ်ချက် ရေးပေးပါ။',
    },
    {
      id: 'tch_step_6',
      order: 7,
      iconName: 'Users',
      estimatedMinutes: 1,
      tabNameEn: 'My students',
      tabNameMy: 'ကျွန်ုပ်၏ ကျောင်းသားများ',
      titleEn: 'My students',
      titleMy: 'ကျောင်းသားများ၏ လှုပ်ရှားမှုနှင့် တိုးတက်မှု ကြည့်ရှုခြင်း',
      descriptionEn:
        'See who is online, last seen, progress and weak skills · send messages · assign practice.',
      descriptionMy:
        'မည်သူ Online ရှိနေသည်၊ နောက်ဆုံးဝင်ရောက်ချိန်၊ တိုးတက်မှုနှင့် အားနည်းချက်များကို ကြည့်ပါ · စာပို့ပါ · လေ့ကျင့်ခန်း ပေးပါ။',
      openButtonLabelEn: 'Open My Students →',
      openButtonLabelMy: 'ကျွန်ုပ်၏ ကျောင်းသားများ ဖွင့်ရန် →',
      targetTab: 'my_students',
      spotlightId: 'teacher-my-students-monitor',
      spotlightTextEn:
        'See your assigned students live: who is online right now, what question they are answering, flags, and full attempt details.',
      spotlightTextMy:
        'သင့်အတန်းမှ ကျောင်းသားများ Online ရှိမရှိ၊ မည်သည့်လေ့ကျင့်ခန်း ဖြေနေသည်နှင့် တိုးတက်မှုအသေးစိတ်ကို တိုက်ရိုက်ကြည့်ရှုပါ။',
      miniCards: [
        {
          titleEn: 'Monitor live online status',
          titleMy: 'Online အခြေအနေ တိုက်ရိုက်ကြည့်ပါ',
          descEn: 'See who is Online now, Idle, or Last seen, and which practice set they are working on.',
          descMy: 'ကျောင်းသားများ Online ဖြစ်နေမှု၊ နောက်ဆုံးဝင်ရောက်ချိန်နှင့် လက်ရှိဖြေနေသော မေးခွန်းကို တိုက်ရိုက်ကြည့်ပါ။',
        },
        {
          titleEn: 'Inspect progress & flags',
          titleMy: 'တိုးတက်မှုနှင့် သတိပေးချက်များ စစ်ပါ',
          descEn: 'Spot students inactive 7+ days, scoring below 60%, or missing 2+ classes.',
          descMy: '၇ ရက်ကျော် မဝင်ရောက်သူများ၊ ပျမ်းမျှ ၆၀% အောက် ရသူများနှင့် အတန်း ၂ ကြိမ် ပျက်ကွက်သူများကို အလွယ်တကူ စစ်ဆေးပါ။',
        },
        {
          titleEn: 'Message & assign practice',
          titleMy: 'စာပို့ပြီး လေ့ကျင့်ခန်း တာဝန်ပေးပါ',
          descEn: 'Click any student to inspect every question answer, send a message, or assign extra practice.',
          descMy: 'ကျောင်းသားတစ်ဦးချင်းစီကို နှိပ်၍ အဖြေအသေးစိတ်ကြည့်ခြင်း၊ စာပို့ခြင်းနှင့် လေ့ကျင့်ခန်းပေးခြင်းများ ပြုလုပ်ပါ။',
        },
      ],
      tipEn: 'Message students who have been inactive for 7 days.',
      tipMy: '၇ ရက်ဆက်တိုက် ဝက်ဘ်ဆိုက်သို့ မဝင်ရောက်သော ကျောင်းသားများကို ဆက်သွယ်အားပေးပါ။',
    },
  ],
  owner: [
    {
      id: 'own_step_1',
      order: 1,
      iconName: 'Settings',
      estimatedMinutes: 1,
      tabNameEn: 'School setup',
      tabNameMy: 'ကျောင်း အပြင်အဆင်',
      titleEn: 'School setup',
      titleMy: 'ကျောင်းအချက်အလက်နှင့် ငွေပေးချေမှု စနစ် သတ်မှတ်ခြင်း',
      descriptionEn:
        'Settings › school info, payments (KBZPay/WavePay/bank), website & landing page, languages, "Where my students are from".',
      descriptionMy:
        'Settings တွင် ကျောင်းအချက်အလက်၊ KBZPay/WavePay/ဘဏ်အကောင့်များ၊ Website၊ ဘာသာစကားနှင့် ကျောင်းသားများ၏ နိုင်ငံ/စံတော်ချိန် စစ်ဆေးပါ။',
      openButtonLabelEn: 'Open Settings →',
      openButtonLabelMy: 'Settings ဖွင့်ရန် →',
      targetTab: 'settings',
      spotlightId: 'admin-settings-workspace',
      spotlightTextEn:
        'Configure school info, KBZPay / WavePay / Bank accounts, international currencies, and bilingual translations here.',
      spotlightTextMy:
        'ကျောင်းအချက်အလက်၊ KBZPay / WavePay / ဘဏ်အကောင့်များနှင့် ဘာသာစကား အပြင်အဆင်များကို ဤနေရာတွင် သတ်မှတ်ပါ။',
      miniCards: [
        {
          titleEn: 'School info & payments',
          titleMy: 'ကျောင်းအချက်အလက်နှင့် ငွေလက်ခံအကောင့်များ',
          descEn: 'Add KBZPay, WavePay, AYA/KBZ/CB Bank details and optional international payment methods.',
          descMy: 'KBZPay, WavePay နှင့် ဘဏ်အကောင့် အချက်အလက်များကို ပြည့်စုံစွာ ထည့်သွင်းထားပါ။',
        },
        {
          titleEn: 'Website & languages (EN + မြန်မာ)',
          titleMy: 'ဝက်ဘ်ဆိုက်နှင့် ဘာသာစကားများ',
          descEn: 'Customise landing page copy, FAQs, testimonials, and bilingual English/Myanmar labels.',
          descMy: 'ပင်မစာမျက်နှာ၊ အမေးအဖြေများနှင့် အင်္ဂလိပ်/မြန်မာ ဘာသာပြန်ချက်များကို စိတ်ကြိုက်ပြင်ဆင်ပါ။',
        },
        {
          titleEn: 'Where my students are from',
          titleMy: 'ကျောင်းသားများ၏ နိုင်ငံနှင့် စံတော်ချိန်',
          descEn: 'See student countries and time zones on School Home so schedules work worldwide.',
          descMy: 'နိုင်ငံအသီးသီးမှ ကျောင်းသားများ၏ စံတော်ချိန်များကို School Home တွင် တစ်စုတစ်စည်းတည်း ကြည့်ရှုပါ။',
        },
      ],
      tipEn: 'Fill in payment details before sending the first invoice.',
      tipMy: 'ပထမဆုံး သင်တန်းကြေး တောင်းခံလွှာ မပို့မီ ငွေပေးချေမှု အကောင့်အချက်အလက်များကို ဦးစွာ ဖြည့်သွင်းပါ။',
    },
    {
      id: 'own_step_2',
      order: 2,
      iconName: 'PlusCircle',
      estimatedMinutes: 1,
      tabNameEn: 'Create a class',
      tabNameMy: 'အတန်းသစ် ဖွင့်ရန်',
      titleEn: 'Create a class',
      titleMy: 'အတန်းသစ် (Class Cohort) ဖွဲ့စည်းခြင်း',
      descriptionEn:
        'Level, format, teachers, price · start and end date · level template or flexible plan.',
      descriptionMy:
        'Level, အတန်းအမျိုးအစား, ဆရာ, သင်တန်းကြေး · စတင်မည့်ရက်နှင့် ပြီးဆုံးမည့်ရက် · Empower အစဉ်လိုက် သို့မဟုတ် Flexible အစီအစဉ် ရွေးပါ။',
      openButtonLabelEn: 'Open Classes →',
      openButtonLabelMy: 'အတန်းများ စာမျက်နှာ ဖွင့်ရန် →',
      targetTab: 'classes',
      spotlightId: 'admin-classes-wizard-banner',
      spotlightTextEn:
        'Click "+ New class (Wizard)" or use Quick Class Cohort to set start/end dates, days, fee, and Empower lesson schedule.',
      spotlightTextMy:
        '"+ New class (Wizard)" ကိုနှိပ်၍ အတန်းသစ်ဖွင့်ခြင်း၊ စတင်/ပြီးဆုံးရက် သတ်မှတ်ခြင်းနှင့် သင်ခန်းစာချိတ်ဆက်ခြင်းများ ပြုလုပ်ပါ။',
      miniCards: [
        {
          titleEn: 'Pick level, format & price',
          titleMy: 'Level၊ အတန်းပုံစံနှင့် သင်တန်းကြေး ရွေးပါ',
          descEn: 'Choose A1–C1, Group or 1-on-1, assign teachers, and set your fee per course, month, or session.',
          descMy: 'A1–C1 Level၊ Group သို့မဟုတ် 1-on-1 ရွေးချယ်ပြီး ဆရာနှင့် သင်တန်းကြေး သတ်မှတ်ပါ။',
        },
        {
          titleEn: 'Set start & end date',
          titleMy: 'စတင်ရက်နှင့် ပြီးဆုံးရက် သတ်မှတ်ပါ',
          descEn: 'Pick 1, 2, 3, 6 months or custom dates — sessions are created only within your date window.',
          descMy: '၁ လ၊ ၂ လ၊ ၃ လ၊ ၆ လ သို့မဟုတ် စိတ်ကြိုက်ရက်စွဲ ရွေးပါ — သတ်မှတ်ရက်အတွင်း၌သာ စာသင်ချိန်များ ဖန်တီးပေးပါသည်။',
        },
        {
          titleEn: 'Level template or flexible plan',
          titleMy: 'Empower အစဉ်လိုက် သို့မဟုတ် Flexible ရွေးပါ',
          descEn: 'Auto-load all 36 Empower lessons + practice sets in 1 click, or keep sessions flexible for 1-on-1.',
          descMy: 'Empower သင်ခန်းစာ ၃၆ ခုနှင့် လေ့ကျင့်ခန်းများကို တစ်ချက်နှိပ်ရုံဖြင့် အသင့်ချိတ်ဆက်နိုင်ပါသည်။',
        },
      ],
      tipEn: 'Apply the level template to add all 36 lessons and practice sets in one click.',
      tipMy: 'Level Template ကို အသုံးပြုခြင်းဖြင့် သင်ခန်းစာ ၃၆ ခုနှင့် လေ့ကျင့်ခန်းအားလုံးကို တစ်ချက်တည်းဖြင့် ထည့်သွင်းနိုင်ပါသည်။',
    },
    {
      id: 'own_step_3',
      order: 3,
      iconName: 'Users',
      estimatedMinutes: 1,
      tabNameEn: 'Add students',
      tabNameMy: 'ကျောင်းသားများ ထည့်ရန်',
      titleEn: 'Add students',
      titleMy: 'ကျောင်းသားများ အတန်းထဲသို့ ထည့်သွင်းခြင်း',
      descriptionEn:
        'Send class code / link / QR, or assign from Users & roles · convert leads from Admissions.',
      descriptionMy:
        'အတန်းကုဒ် (Join Code) / လင့်ခ် / QR ပေးပို့ပါ သို့မဟုတ် Users & roles မှ တိုက်ရိုက်ထည့်ပါ · Admissions မှ ကျောင်းသားသစ်များကို အတန်းသွင်းပါ။',
      openButtonLabelEn: 'Open Users & Roles →',
      openButtonLabelMy: 'Users & Roles ဖွင့်ရန် →',
      targetTab: 'users',
      spotlightId: 'admin-users-panel',
      spotlightTextEn:
        'Approve pending accounts, assign students to any class cohort in one click, or share the class Join Code.',
      spotlightTextMy:
        'အကောင့်သစ်များကို အတည်ပြုပြီး အတန်းထဲသို့ တိုက်ရိုက်ထည့်သွင်းနိုင်သလို Join Code လည်း ပေးပို့နိုင်ပါသည်။',
      miniCards: [
        {
          titleEn: 'Share class code, link or QR',
          titleMy: 'Join Code သို့မဟုတ် လင့်ခ် ပေးပို့ပါ',
          descEn: 'Copy the class Join Code or invite link so students self-enroll upon sign-in.',
          descMy: 'ကျောင်းသားများ ကိုယ်တိုင် အတန်းဝင်နိုင်ရန် Join Code သို့မဟုတ် ဖိတ်ခေါ်လင့်ခ်ကို ပေးပို့ပါ။',
        },
        {
          titleEn: 'Assign from Users & roles',
          titleMy: 'Users & roles မှ တိုက်ရိုက် အတန်းသွင်းပါ',
          descEn: 'Pick any student in Users & roles or on the class card to enroll them immediately.',
          descMy: 'Users & roles သို့မဟုတ် အတန်းကတ်မှတစ်ဆင့် ကျောင်းသားကို တိုက်ရိုက် ရွေးချယ်ထည့်သွင်းပါ။',
        },
        {
          titleEn: 'Convert leads from Admissions',
          titleMy: 'Admissions မှ ကျောင်းသားသစ် ပြောင်းလဲပါ',
          descEn: 'Turn placement test and trial bookings into active enrolled students.',
          descMy: 'Placement Test နှင့် အစမ်းသင်တန်း လျှောက်ထားသူများကို သင်တန်းသားအဖြစ် ပြောင်းလဲပါ။',
        },
      ],
      tipEn: 'Students who join with a class code are placed in the right class automatically.',
      tipMy: 'Join Code ဖြင့် ဝင်ရောက်သော ကျောင်းသားများသည် သက်ဆိုင်ရာ အတန်းနှင့် Level ထဲသို့ အလိုအလျောက် ရောက်ရှိပါသည်။',
    },
    {
      id: 'own_step_4',
      order: 4,
      iconName: 'CreditCard',
      estimatedMinutes: 1,
      tabNameEn: 'Invoices & payments',
      tabNameMy: 'သင်တန်းကြေးနှင့် ငွေစာရင်း',
      titleEn: 'Invoices & payments',
      titleMy: 'သင်တန်းကြေး တောင်းခံလွှာနှင့် ငွေပေးချေမှု စစ်ဆေးခြင်း',
      descriptionEn:
        'Create invoice · approve payment proof · send receipt.',
      descriptionMy:
        'သင်တန်းကြေး တောင်းခံလွှာ ဖန်တီးပါ · ကျောင်းသားတင်ထားသော ငွေလွှဲပြေစာကို အတည်ပြုပါ · ပြေစာ ထုတ်ပေးပါ။',
      openButtonLabelEn: 'Open Finance & Invoices →',
      openButtonLabelMy: 'ဘဏ္ဍာရေးနှင့် သင်တန်းကြေး ဖွင့်ရန် →',
      targetTab: 'finance',
      spotlightId: 'admin-finance-workspace',
      spotlightTextEn:
        'Create invoices, review uploaded payment screenshots in the Payment Proof Queue, and approve to issue receipts.',
      spotlightTextMy:
        'သင်တန်းကြေး တောင်းခံလွှာများ ဖန်တီးခြင်းနှင့် ငွေလွှဲ Screenshot များကို စစ်ဆေးအတည်ပြုခြင်းကို ဤနေရာတွင် ပြုလုပ်ပါ။',
      miniCards: [
        {
          titleEn: 'Create student invoices',
          titleMy: 'သင်တန်းကြေး တောင်းခံလွှာ ထုတ်ပါ',
          descEn: 'Generate invoices for individual students or an entire class cohort with optional discounts.',
          descMy: 'ကျောင်းသားတစ်ဦးချင်း သို့မဟုတ် အတန်းတစ်ခုလုံးအတွက် သင်တန်းကြေး တောင်းခံလွှာများ ထုတ်ပေးပါ။',
        },
        {
          titleEn: 'Approve payment proofs',
          titleMy: 'ငွေလွှဲပြေစာများကို စစ်ဆေးအတည်ပြုပါ',
          descEn: 'Inspect the uploaded KBZPay / WavePay screenshot and reference number, then click Approve.',
          descMy: 'ကျောင်းသား တင်ပေးသော ငွေလွှဲ Screenshot နှင့် လုပ်ငန်းစဉ်အမှတ်ကို စစ်ဆေးပြီး Approve နှိပ်ပါ။',
        },
        {
          titleEn: 'Auto-issue official receipt',
          titleMy: 'တရားဝင် ပြေစာ အလိုအလျောက် ထုတ်ပေးပါ',
          descEn: 'Approving a payment proof marks the invoice Paid and generates a downloadable receipt.',
          descMy: 'အတည်ပြုလိုက်သည်နှင့် Invoice ကို Paid အဖြစ် သတ်မှတ်ပြီး ပြေစာ အလိုအလျောက် ထုတ်ပေးပါသည်။',
        },
      ],
      tipEn: 'Approving a payment automatically creates the receipt for the student.',
      tipMy: 'ငွေလွှဲပြေစာကို အတည်ပြုလိုက်သည်နှင့် ကျောင်းသားအတွက် ငွေလက်ခံပြေစာကို အလိုအလျောက် ထုတ်ပေးပါသည်။',
    },
    {
      id: 'own_step_5',
      order: 5,
      iconName: 'BookOpen',
      estimatedMinutes: 1,
      tabNameEn: 'Content & practice',
      tabNameMy: 'သင်ခန်းစာနှင့် မေးခွန်းဘဏ်',
      titleEn: 'Content & practice',
      titleMy: 'သင်ခန်းစာများနှင့် လေ့ကျင့်ခန်း မေးခွန်းများ စီမံခြင်း',
      descriptionEn:
        'Edit starter practice questions · add your own · approve teacher drafts.',
      descriptionMy:
        'အသင့်ပါဝင်သော လေ့ကျင့်ခန်းမေးခွန်းများကို ပြင်ဆင်ပါ · မေးခွန်းသစ်များ ထပ်ထည့်ပါ · ဆရာများ တင်ပြသော မူကြမ်းများကို အတည်ပြုပါ။',
      openButtonLabelEn: 'Open Content Studio →',
      openButtonLabelMy: 'Content Studio ဖွင့်ရန် →',
      targetTab: 'content_studio',
      spotlightId: 'admin-content-studio',
      spotlightTextEn:
        'Browse all A1–C1 starter lessons & practice sets, edit any question, import CSV/Sheets, or approve teacher drafts.',
      spotlightTextMy:
        'A1–C1 သင်ခန်းစာနှင့် လေ့ကျင့်ခန်းများကို စိတ်ကြိုက်ပြင်ဆင်ခြင်း၊ မေးခွန်းသစ်ထည့်ခြင်းနှင့် အတည်ပြုခြင်းများ ပြုလုပ်ပါ။',
      miniCards: [
        {
          titleEn: 'Edit starter practice questions',
          titleMy: 'အသင့်ပါသော မေးခွန်းများကို ပြင်ဆင်ပါ',
          descEn: 'Customise any of the 216+ Cambridge Empower starter practice sets across A1–C1.',
          descMy: 'A1 မှ C1 အထိ အသင့်ပါဝင်သော Empower လေ့ကျင့်ခန်းများကို စိတ်ကြိုက် ပြင်ဆင်နိုင်ပါသည်။',
        },
        {
          titleEn: 'Add your own lessons & sets',
          titleMy: 'ကိုယ်ပိုင် သင်ခန်းစာနှင့် မေးခွန်းများ ထည့်ပါ',
          descEn: 'Build block-based lessons, 16 question types, or bulk-import from CSV / Excel.',
          descMy: 'သင်ခန်းစာသစ်များနှင့် မေးခွန်းပုံစံ ၁၆ မျိုးကို ကိုယ်တိုင်ဖန်တီးပါ သို့မဟုတ် CSV ဖြင့် တင်သွင်းပါ။',
        },
        {
          titleEn: 'Approve teacher drafts',
          titleMy: 'ဆရာများ၏ မူကြမ်းများကို အတည်ပြုပါ',
          descEn: 'Review submitted teacher lessons and assessments before publishing to students.',
          descMy: 'ဆရာများ ရေးသားတင်ပြသော သင်ခန်းစာများကို စစ်ဆေးပြီး ကျောင်းသားများထံ Publish ပြုလုပ်ပါ။',
        },
      ],
      tipEn: 'Speaking questions are optional by default so shy students still finish the set.',
      tipMy: 'Speaking မေးခွန်းများကို ပုံသေအားဖြင့် Optional ထားရှိပေးသဖြင့် ကျောင်းသားတိုင်း လေ့ကျင့်ခန်းကို ပြီးဆုံးအောင် ဖြေဆိုနိုင်ပါသည်။',
    },
    {
      id: 'own_step_6',
      order: 6,
      iconName: 'BarChart3',
      estimatedMinutes: 1,
      tabNameEn: 'Monitor & results',
      tabNameMy: 'ကျောင်းသား စောင့်ကြည့်ရေးနှင့် ရလဒ်',
      titleEn: 'Monitor & results',
      titleMy: 'ကျောင်းသားများ၏ လှုပ်ရှားမှု၊ ရလဒ်နှင့် အောင်လက်မှတ်များ',
      descriptionEn:
        'See all students live · attendance, practice, marking queue · issue report cards and certificates.',
      descriptionMy:
        'ကျောင်းသားအားလုံး၏ Live လှုပ်ရှားမှုကို ကြည့်ပါ · ကျောင်းခေါ်ချိန်၊ လေ့ကျင့်ခန်းနှင့် အမှတ်ခြစ်ရန်စာရင်း စစ်ပါ · အစီရင်ခံစာနှင့် အောင်လက်မှတ် ထုတ်ပေးပါ။',
      openButtonLabelEn: 'Open Student Activity Monitor →',
      openButtonLabelMy: 'ကျောင်းသား လှုပ်ရှားမှု စောင့်ကြည့်ရေး ဖွင့်ရန် →',
      targetTab: 'student_monitor',
      spotlightId: 'admin-student-activity-monitor',
      spotlightTextEn:
        'See every student across your school live: who is online now, active this week, inactive 7+ days, and every practice attempt.',
      spotlightTextMy:
        'ကျောင်းသားအားလုံး၏ Online အခြေအနေ၊ လက်ရှိလုပ်ဆောင်နေမှု၊ ရမှတ်များနှင့် အဖြေအသေးစိတ်ကို တိုက်ရိုက် ကြည့်ရှုစစ်ဆေးပါ။',
      miniCards: [
        {
          titleEn: 'See all students live',
          titleMy: 'ကျောင်းသားအားလုံးကို တိုက်ရိုက် ကြည့်ပါ',
          descEn: 'Track who is online right now, what practice set they are on, and school-wide averages.',
          descMy: 'လက်ရှိ Online ရှိနေသူများ၊ ဖြေဆိုနေသော လေ့ကျင့်ခန်းများနှင့် အတန်းအလိုက် ပျမ်းမျှရမှတ်များကို ကြည့်ပါ။',
        },
        {
          titleEn: 'Check attendance & marking backlog',
          titleMy: 'ကျောင်းခေါ်ချိန်နှင့် အမှတ်ခြစ်ရန် လက်ကျန်စစ်ပါ',
          descEn: 'Spot inactive 7+ day flags, below-60% alerts, and pending writing/speaking tasks.',
          descMy: '၇ ရက်ကျော် ပျက်ကွက်သူများ၊ ၆၀% အောက် ရသူများနှင့် ဆရာများ အမှတ်ခြစ်ရန် ကျန်ရှိမှုများကို စစ်ဆေးပါ။',
        },
        {
          titleEn: 'Issue report cards & certificates',
          titleMy: 'ရလဒ်မှတ်တမ်းနှင့် အောင်လက်မှတ် ထုတ်ပေးပါ',
          descEn: 'Generate printable A4 report cards and verifiable QR completion certificates.',
          descMy: 'A4 အရည်အချင်း မှတ်တမ်းလွှာများနှင့် QR စစ်ဆေးနိုင်သော သင်တန်းဆင်း အောင်လက်မှတ်များ ထုတ်ပေးပါ။',
        },
      ],
      tipEn: 'Check the Student Activity page to see who is online and who needs help.',
      tipMy: 'မည်သည့်ကျောင်းသားများ Online လေ့လာနေပြီး မည်သူ့ကို ကူညီပေးရမည်ကို Student Activity စာမျက်နှာတွင် ကြည့်ရှုပါ။',
    },
  ],
  guardian: [
    {
      id: 'par_step_1',
      order: 1,
      iconName: 'UserCheck',
      estimatedMinutes: 1,
      tabNameEn: 'Link your child',
      tabNameMy: 'သားသမီး အကောင့်ချိတ်ဆက်ရန်',
      titleEn: 'Link your child',
      titleMy: 'သင့်ကလေး၏ အကောင့်နှင့် ချိတ်ဆက်ခြင်း',
      descriptionEn:
        'Verify your linked child profile and set your preferred time zone and language (English / မြန်မာ).',
      descriptionMy:
        'ချိတ်ဆက်ထားသော သင့်ကလေး၏ အချက်အလက်ကို စစ်ဆေးပြီး စံတော်ချိန်နှင့် ဘာသာစကား (English / မြန်မာ) ရွေးချယ်ပါ။',
      openButtonLabelEn: 'Open Child Overview →',
      openButtonLabelMy: 'ကလေး၏ ပင်မစာမျက်နှာ ဖွင့်ရန် →',
      targetTab: 'overview',
      spotlightId: 'guardian-child-summary',
      spotlightTextEn:
        'See your linked child’s name, enrolled CEFR level, and class cohort summary right at the top.',
      spotlightTextMy:
        'ချိတ်ဆက်ထားသော သင့်ကလေး၏ အမည်၊ တက်ရောက်နေသော Level နှင့် အတန်းအချက်အလက်ကို ဤနေရာတွင် ကြည့်ရှုပါ။',
      miniCards: [
        {
          titleEn: 'Verify linked child profile',
          titleMy: 'ကလေး၏ အချက်အလက် စစ်ဆေးပါ',
          descEn: 'Confirm your child’s name, current Cambridge Empower level, and assigned teacher.',
          descMy: 'သင့်ကလေး၏ အမည်၊ လက်ရှိတက်ရောက်နေသော Level နှင့် သင်ကြားပေးနေသော ဆရာကို စစ်ဆေးပါ။',
        },
        {
          titleEn: 'Set your time zone',
          titleMy: 'သင့်စံတော်ချိန် သတ်မှတ်ပါ',
          descEn: 'View all class times accurately in your own local time zone.',
          descMy: 'အတန်းချိန်များအားလုံးကို သင်နေထိုင်ရာ ဒေသစံတော်ချိန်ဖြင့် တိကျစွာ ကြည့်ရှုပါ။',
        },
        {
          titleEn: 'Switch English or မြန်မာ',
          titleMy: 'English သို့မဟုတ် မြန်မာ ပြောင်းပါ',
          descEn: 'Read every progress summary and invoice in English or natural Myanmar.',
          descMy: 'တိုးတက်မှုမှတ်တမ်းနှင့် သင်တန်းကြေး စာရင်းများကို အင်္ဂလိပ် သို့မဟုတ် မြန်မာဘာသာဖြင့် ဖတ်ရှုပါ။',
        },
      ],
      tipEn: 'Ask Teacher Hein if you need to link an additional child to your parent account.',
      tipMy: 'ကလေးနောက်တစ်ဦး ထပ်မံချိတ်ဆက်လိုပါက ဆရာဟိန်းထံ ဆက်သွယ်ပေးပါ။',
    },
    {
      id: 'par_step_2',
      order: 2,
      iconName: 'Calendar',
      estimatedMinutes: 1,
      tabNameEn: 'See the class schedule',
      tabNameMy: 'အတန်း အချိန်ဇယား',
      titleEn: 'See the class schedule',
      titleMy: 'အတန်း အချိန်ဇယားနှင့် စာသင်ရက်များ ကြည့်ရှုခြင်း',
      descriptionEn:
        'Check upcoming class sessions, weekly days, and holiday skips in your time zone.',
      descriptionMy:
        'လာမည့် အတန်းချိန်များ၊ အပတ်စဉ် စာသင်ရက်များနှင့် ရုံးပိတ်ရက်များကို သင့်စံတော်ချိန်ဖြင့် ကြည့်ရှုပါ။',
      openButtonLabelEn: 'Open Class Schedule →',
      openButtonLabelMy: 'အတန်း အချိန်ဇယား ဖွင့်ရန် →',
      targetTab: 'overview',
      spotlightId: 'student-next-class-card',
      spotlightTextEn:
        'Here is your child’s next scheduled live class and full upcoming session calendar.',
      spotlightTextMy:
        'သင့်ကလေး၏ လာမည့် တိုက်ရိုက်အတန်းချိန်နှင့် စာသင်ရက် အချိန်ဇယားကို ဤနေရာတွင် ကြည့်ရှုနိုင်ပါသည်။',
      miniCards: [
        {
          titleEn: 'See the next live session',
          titleMy: 'လာမည့် အတန်းချိန်ကို ကြည့်ပါ',
          descEn: 'Check the date, start time, and lesson topic for the upcoming class.',
          descMy: 'လာမည့် အတန်း၏ ရက်စွဲ၊ အချိန်နှင့် သင်ကြားမည့် သင်ခန်းစာခေါင်းစဉ်ကို စစ်ဆေးပါ။',
        },
        {
          titleEn: 'Review weekly schedule days',
          titleMy: 'အပတ်စဉ် စာသင်ရက်များ စစ်ပါ',
          descEn: 'See which days of the week your child has English class.',
          descMy: 'တစ်ပတ်လျှင် မည်သည့်နေ့ရက်များ၌ အတန်းရှိသည်ကို အလွယ်တကူ ကြည့်ရှုပါ။',
        },
        {
          titleEn: 'Check make-up or holiday dates',
          titleMy: 'အစားထိုးအတန်းနှင့် ပိတ်ရက်များ ကြည့်ပါ',
          descEn: 'Stay informed about Myanmar holiday breaks and scheduled make-up lessons.',
          descMy: 'သင်တန်းပိတ်ရက်များနှင့် အစားထိုး သင်ကြားမည့် ရက်စွဲများကို သိရှိနိုင်ပါသည်။',
        },
      ],
      tipEn: 'Help your child sign in 10 minutes before class starts.',
      tipMy: 'အတန်းမစမီ ၁၀ မိနစ်ကြိုတင်၍ ကလေးကို အဆင်သင့် ဝင်ရောက်စေပါ။',
    },
    {
      id: 'par_step_3',
      order: 3,
      iconName: 'BarChart3',
      estimatedMinutes: 1,
      tabNameEn: 'Check progress & attendance',
      tabNameMy: 'တိုးတက်မှုနှင့် ကျောင်းခေါ်ချိန်',
      titleEn: 'Check progress and attendance',
      titleMy: 'သင်ယူမှု တိုးတက်မှုနှင့် ကျောင်းတက်မှန်ကန်မှု စစ်ဆေးခြင်း',
      descriptionEn:
        'Review attendance records, completed lessons, quiz averages, and term report cards.',
      descriptionMy:
        'ကျောင်းတက်ရောက်မှု မှတ်တမ်း၊ ပြီးဆုံးသွားသော သင်ခန်းစာများ၊ လေ့ကျင့်ခန်း ရမှတ်များနှင့် Report Card ကို စစ်ဆေးပါ။',
      openButtonLabelEn: 'Open Progress & Attendance →',
      openButtonLabelMy: 'တိုးတက်မှုနှင့် ရမှတ်များ ဖွင့်ရန် →',
      targetTab: 'grades',
      spotlightId: 'student-grades-panel',
      spotlightTextEn:
        'Track your child’s attendance percentage, practice scores, teacher feedback, and printable report cards.',
      spotlightTextMy:
        'သင့်ကလေး၏ ကျောင်းတက်နှုန်း၊ လေ့ကျင့်ခန်း ရမှတ်များနှင့် ဆရာ့မှတ်ချက်များကို ဤနေရာတွင် ကြည့်ရှုပါ။',
      miniCards: [
        {
          titleEn: 'Check attendance history',
          titleMy: 'ကျောင်းတက်ရောက်မှု စစ်ဆေးပါ',
          descEn: 'See Present, Late, Absent, and Excused records for every session.',
          descMy: 'စာသင်ချိန်တိုင်းအတွက် တက်ရောက်မှု (Present / Late / Absent / Excused) မှတ်တမ်းကို ကြည့်ပါ။',
        },
        {
          titleEn: 'View practice scores & skills',
          titleMy: 'လေ့ကျင့်ခန်း ရမှတ်များ ကြည့်ပါ',
          descEn: 'Follow your child’s progress across Grammar, Vocabulary, Reading, Listening, and Writing.',
          descMy: 'Grammar, Vocabulary, Reading, Listening နှင့် Writing ဘာသာရပ်အလိုက် တိုးတက်မှုကို ကြည့်ပါ။',
        },
        {
          titleEn: 'Download report cards',
          titleMy: 'Report Card ဒေါင်းလုဒ်ဆွဲပါ',
          descEn: 'Print or save official term report cards and level completion certificates.',
          descMy: 'တရားဝင် အရည်အချင်း မှတ်တမ်းလွှာ (Report Card) နှင့် အောင်လက်မှတ်များကို သိမ်းဆည်းပါ။',
        },
      ],
      tipEn: 'Praise consistent weekly practice — steady effort builds fluency fastest.',
      tipMy: 'အပတ်စဉ် ပုံမှန်လေ့ကျင့်မှုကို အားပေးချီးကျူးပါ — ပုံမှန်ကြိုးစားမှုသည် အမြန်ဆုံး တိုးတက်စေပါသည်။',
    },
    {
      id: 'par_step_4',
      order: 4,
      iconName: 'CreditCard',
      estimatedMinutes: 1,
      tabNameEn: 'Fees & receipts',
      tabNameMy: 'သင်တန်းကြေးနှင့် ပြေစာ',
      titleEn: 'Fees & receipts',
      titleMy: 'သင်တန်းကြေး ပေးသွင်းခြင်းနှင့် ပြေစာ ထုတ်ယူခြင်း',
      descriptionEn:
        'View open invoices, upload KBZPay / WavePay / bank payment proof, and download receipts.',
      descriptionMy:
        'သင်တန်းကြေး တောင်းခံလွှာများကို ကြည့်ရှုပြီး ငွေလွှဲပြေစာ Screenshot တင်ကာ တရားဝင် ပြေစာ ထုတ်ယူပါ။',
      openButtonLabelEn: 'Open Fees & Receipts →',
      openButtonLabelMy: 'သင်တန်းကြေးနှင့် ပြေစာ ဖွင့်ရန် →',
      targetTab: 'fees',
      spotlightId: 'student-fees-panel',
      spotlightTextEn:
        'View tuition invoices here, upload your payment screenshot, and download official receipts.',
      spotlightTextMy:
        'သင်တန်းကြေး တောင်းခံလွှာများ ကြည့်ရှုခြင်း၊ ငွေလွှဲ Screenshot တင်ခြင်းနှင့် ပြေစာ ထုတ်ယူခြင်းများ ပြုလုပ်ပါ။',
      miniCards: [
        {
          titleEn: 'Check tuition invoices',
          titleMy: 'သင်တန်းကြေး တောင်းခံလွှာ စစ်ပါ',
          descEn: 'See upcoming due dates and payment account instructions.',
          descMy: 'ပေးသွင်းရမည့် ရက်စွဲ၊ ပမာဏနှင့် ငွေလွှဲရမည့် အကောင့်များကို စစ်ဆေးပါ။',
        },
        {
          titleEn: 'Upload payment screenshot',
          titleMy: 'ငွေလွှဲ Screenshot တင်ပေးပါ',
          descEn: 'Submit your KBZPay, WavePay, or bank transfer screenshot for fast verification.',
          descMy: 'KBZPay, WavePay သို့မဟုတ် ဘဏ်ငွေလွှဲ Screenshot ကို တင်သွင်းပြီး အတည်ပြုချက် ရယူပါ။',
        },
        {
          titleEn: 'Save official receipts',
          titleMy: 'ငွေလက်ခံပြေစာ သိမ်းဆည်းပါ',
          descEn: 'Download verified payment receipts for your family records.',
          descMy: 'အတည်ပြုပြီးသော တရားဝင် ငွေလက်ခံပြေစာများကို ဒေါင်းလုဒ်ဆွဲ၍ သိမ်းဆည်းပါ။',
        },
      ],
      tipEn: 'Include the last 6 digits of your transaction reference for instant confirmation.',
      tipMy: 'အမြန်ဆုံး အတည်ပြုနိုင်ရန် ငွေလွှဲလုပ်ငန်းစဉ်အမှတ် နောက်ဆုံး ၆ လုံးကိုပါ ထည့်သွင်းပေးပါ။',
    },
    {
      id: 'par_step_5',
      order: 5,
      iconName: 'MessageSquare',
      estimatedMinutes: 1,
      tabNameEn: 'Message the teacher',
      tabNameMy: 'ဆရာထံ စာပို့ရန်',
      titleEn: 'Message the teacher',
      titleMy: 'အတန်းပိုင်ဆရာထံ တိုက်ရိုက် ဆက်သွယ်မေးမြန်းခြင်း',
      descriptionEn:
        'Send a direct message to Teacher Hein or your child’s assigned teacher anytime.',
      descriptionMy:
        'ဆရာဟိန်း သို့မဟုတ် သင့်ကလေး၏ အတန်းပိုင်ဆရာထံ အချိန်မရွေး တိုက်ရိုက် စာပို့ဆက်သွယ်နိုင်ပါသည်။',
      openButtonLabelEn: 'Open Messages →',
      openButtonLabelMy: 'စာပို့ရန် စာမျက်နှာ ဖွင့်ရန် →',
      targetTab: 'messages',
      spotlightId: 'student-messages-panel',
      spotlightTextEn:
        'Read class announcements and send a private message to your child’s teacher here.',
      spotlightTextMy:
        'ကျောင်းကြေညာချက်များ ဖတ်ရှုခြင်းနှင့် ဆရာထံ သီးသန့် စာပို့ဆက်သွယ်ခြင်းကို ဤနေရာတွင် ပြုလုပ်နိုင်ပါသည်။',
      miniCards: [
        {
          titleEn: 'Read class announcements',
          titleMy: 'အတန်းကြေညာချက်များ ဖတ်ပါ',
          descEn: 'Stay up to date with class notices, exam dates, and school announcements.',
          descMy: 'အတန်းဆိုင်ရာ အသိပေးချက်များနှင့် စာမေးပွဲရက်စွဲများကို အချိန်နှင့်တစ်ပြေးညီ ဖတ်ရှုပါ။',
        },
        {
          titleEn: 'Message the teacher directly',
          titleMy: 'ဆရာထံ တိုက်ရိုက် စာပို့ပါ',
          descEn: 'Ask questions about your child’s learning progress or notify about an absence.',
          descMy: 'ကလေး၏ သင်ယူမှုအခြေအနေ မေးမြန်းခြင်း သို့မဟုတ် ခွင့်တိုင်ကြားခြင်းများ ပြုလုပ်နိုင်ပါသည်။',
        },
        {
          titleEn: 'Request a reschedule if needed',
          titleMy: 'အချိန်ပြောင်းလဲရန် လျှောက်ထားပါ',
          descEn: 'For 1-on-1 private sessions, request a reschedule in advance when plans change.',
          descMy: '1-on-1 အတန်းများအတွက် အချိန်ပြောင်းလဲလိုပါက ကြိုတင် အကြောင်းကြားနိုင်ပါသည်။',
        },
      ],
      tipEn: 'If your child cannot attend a session, send a quick message in advance so we can mark it Excused.',
      tipMy: 'ကလေး အတန်းမတက်နိုင်သည့် ရက်ရှိပါက ကြိုတင်စာပို့ပေးခြင်းဖြင့် ခွင့် (Excused) အဖြစ် မှတ်တမ်းတင်ပေးနိုင်ပါသည်။',
    },
  ],
};

function renderStepIcon(iconName: string, className = 'w-6 h-6') {
  switch (iconName) {
    case 'UserCheck':
      return <UserCheck className={className} />;
    case 'GraduationCap':
      return <GraduationCap className={className} />;
    case 'Video':
      return <Video className={className} />;
    case 'BookOpen':
      return <BookOpen className={className} />;
    case 'Award':
      return <Award className={className} />;
    case 'CreditCard':
      return <CreditCard className={className} />;
    case 'Calendar':
      return <Calendar className={className} />;
    case 'ClipboardCheck':
      return <ClipboardCheck className={className} />;
    case 'Layers':
      return <Layers className={className} />;
    case 'FileCheck':
      return <FileCheck className={className} />;
    case 'Users':
      return <Users className={className} />;
    case 'Settings':
      return <Settings className={className} />;
    case 'PlusCircle':
      return <PlusCircle className={className} />;
    case 'BarChart3':
      return <BarChart3 className={className} />;
    case 'MessageSquare':
      return <MessageSquare className={className} />;
    default:
      return <Sparkles className={className} />;
  }
}

export function getVisibleRoleSteps(
  role: GuidePortalRole,
  customGuides?: GuidesSettingsDoc | null
): GuideStepConfig[] {
  const rawSteps =
    customGuides?.roleGuides?.[role] && customGuides.roleGuides[role].length > 0
      ? customGuides.roleGuides[role]
      : DEFAULT_ROLE_GUIDES[role];
  return [...rawSteps]
    .filter((s) => !s.hidden)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
}

export function computeGuideBadgeText(
  role: GuidePortalRole,
  guideProgress?: UserGuideProgress,
  customGuides?: GuidesSettingsDoc | null
): { completed: number; total: number; isFinished: boolean; badgeText: string } {
  const steps = getVisibleRoleSteps(role, customGuides);
  const total = steps.length;
  const completedSet = new Set(guideProgress?.completedStepIds || []);
  const completed = steps.filter((s) => completedSet.has(s.id)).length;
  const isFinished = total > 0 && completed >= total;
  return {
    completed,
    total,
    isFinished,
    badgeText: `${completed}/${total}`,
  };
}

interface InteractiveGuideWorkspaceProps {
  role: GuidePortalRole;
  profile: UserProfile | null;
  customGuides?: GuidesSettingsDoc | null;
  onNavigateToStepTarget: (targetTab: string, spotlight: { id: string; title: string; text: string }) => void;
  onProgressUpdated?: (nextProgress: UserGuideProgress) => void;
}

export const InteractiveGuideWorkspace: React.FC<InteractiveGuideWorkspaceProps> = ({
  role,
  profile,
  customGuides: externalGuides,
  onNavigateToStepTarget,
  onProgressUpdated,
}) => {
  const { lang } = useTranslation();
  const isMy = lang === 'my';

  const [loadedGuides, setLoadedGuides] = useState<GuidesSettingsDoc | null>(
    externalGuides || null
  );

  useEffect(() => {
    if (externalGuides) {
      setLoadedGuides(externalGuides);
      return;
    }
    let mounted = true;
    getGuidesSettings().then((doc) => {
      if (mounted && doc) setLoadedGuides(doc);
    });
    return () => {
      mounted = false;
    };
  }, [externalGuides]);

  const steps = useMemo(
    () => getVisibleRoleSteps(role, loadedGuides),
    [role, loadedGuides]
  );

  const [completedIds, setCompletedIds] = useState<string[]>(
    profile?.guideProgress?.completedStepIds || []
  );
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile?.guideProgress?.completedStepIds) {
      setCompletedIds(profile.guideProgress.completedStepIds);
    }
  }, [profile?.guideProgress?.completedStepIds]);

  const totalSteps = steps.length;
  const safeIndex = Math.max(0, Math.min(totalSteps - 1, activeIndex));
  const currentStep = steps[safeIndex];

  const completedCount = useMemo(() => {
    const set = new Set(completedIds);
    return steps.filter((s) => set.has(s.id)).length;
  }, [completedIds, steps]);

  const pct = totalSteps > 0 ? Math.round((completedCount / totalSteps) * 100) : 0;
  const allDone = totalSteps > 0 && completedCount >= totalSteps;

  const persistProgress = async (nextIds: string[], nextIdx: number) => {
    const uniqueIds = Array.from(new Set(nextIds));
    const finished = steps.every((s) => uniqueIds.includes(s.id));
    const nextProgress: UserGuideProgress = {
      ...(profile?.guideProgress || {}),
      completedStepIds: uniqueIds,
      currentStepIndex: nextIdx,
      tourFinished: finished || Boolean(profile?.guideProgress?.tourFinished),
      updatedAt: new Date().toISOString(),
    };
    setCompletedIds(uniqueIds);
    onProgressUpdated?.(nextProgress);
    if (profile?.uid && !profile.uid.startsWith('demo_')) {
      setSaving(true);
      try {
        await saveUserGuideProgress(profile.uid, nextProgress);
      } finally {
        setSaving(false);
      }
    }
  };

  const handleToggleStepDone = async (stepId: string, advanceNext = false) => {
    const isAlreadyDone = completedIds.includes(stepId);
    const nextIds = isAlreadyDone
      ? advanceNext
        ? completedIds
        : completedIds.filter((id) => id !== stepId)
      : [...completedIds, stepId];
    const nextIdx =
      advanceNext && safeIndex < totalSteps - 1 ? safeIndex + 1 : safeIndex;
    if (advanceNext && safeIndex < totalSteps - 1) {
      setActiveIndex(nextIdx);
    }
    await persistProgress(nextIds, nextIdx);
  };

  if (!currentStep) return null;

  const isCurrentDone = completedIds.includes(currentStep.id);
  const roleBadgeLabel =
    role === 'student'
      ? isMy
        ? 'ကျောင်းသား လမ်းညွှန်'
        : 'STUDENT GUIDE'
      : role === 'teacher'
      ? isMy
        ? 'ဆရာ လမ်းညွှန်'
        : 'TEACHER GUIDE'
      : role === 'guardian'
      ? isMy
        ? 'မိဘအုပ်ထိန်းသူ လမ်းညွှန်'
        : 'PARENT GUIDE'
      : isMy
      ? 'ကျောင်းအုပ်ချုပ်သူ လမ်းညွှန်'
      : 'OWNER / ADMIN GUIDE';

  return (
    <div className="space-y-6">
      {/* Top Walkthrough Header Banner */}
      <div className="rounded-2xl border border-[#8A1F31]/15 bg-[#FFF2EC] dark:bg-slate-900 dark:border-slate-800 p-6 sm:p-7 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#8A1F31] text-white text-xs font-bold tracking-wider uppercase">
            <Sparkles className="w-3.5 h-3.5 text-[#FFD23F]" />
            <span>
              {isMy ? 'အဆင့်ဆင့် အသုံးပြုနည်း လမ်းညွှန်' : 'INTERACTIVE WALKTHROUGH'}
            </span>
            <span className="opacity-60">·</span>
            <span className="text-[#FFD23F]">{roleBadgeLabel}</span>
          </div>
          <span className="text-xs font-semibold text-[#8A1F31] dark:text-amber-300">
            {isMy
              ? 'မည်သည့်အဆင့်ကိုမဆို နှိပ်၍ ကြည့်ရှုနိုင်ပါသည်'
              : 'Tap any step to jump there'}
          </span>
        </div>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1B1B1F] dark:text-white tracking-tight">
              {isMy
                ? `Heinfinity English အသုံးပြုနည်း အဆင့် (${totalSteps}) ဆင့်`
                : `${totalSteps} Easy Steps to Use Heinfinity English`}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              {role === 'student'
                ? isMy
                  ? 'အတန်းဝင်ရောက်ခြင်း၊ လေ့ကျင့်ခန်းဖြေဆိုခြင်းနှင့် သင်တန်းကြေးပေးသွင်းခြင်းများအတွက် အဆင့်ဆင့် လမ်းညွှန်။'
                  : 'Follow each step to set your time zone, join live classes, practise lessons, and check feedback.'
                : role === 'teacher'
                ? isMy
                  ? 'အတန်းအချိန်ဇယား၊ ကျောင်းခေါ်ချိန်၊ အမှတ်ခြစ်ခြင်းနှင့် ကျောင်းသားများ၏ Live လှုပ်ရှားမှု ကြည့်ရှုရန် လမ်းညွှန်။'
                  : 'Everything you need to run live classes, confirm attendance, mark writing/speaking, and monitor your students live.'
                : role === 'guardian'
                ? isMy
                  ? 'သင့်ကလေး၏ အတန်းချိန်၊ တိုးတက်မှု၊ သင်တန်းကြေးနှင့် ဆရာထံ ဆက်သွယ်ရန် လမ်းညွှန်။'
                  : 'Track your child’s class schedule, attendance, progress, tuition invoices, and teacher messages.'
                : isMy
                ? 'ကျောင်းတည်ဆောက်ခြင်း၊ အတန်းဖွင့်ခြင်း၊ ကျောင်းသားထည့်ခြင်း၊ ငွေစာရင်းနှင့် Live စောင့်ကြည့်ခြင်း လမ်းညွှန်။'
                : 'Set up your school, create cohorts, enroll students, approve payments, manage content, and monitor all students live.'}
            </p>
          </div>

          <div className="w-full md:w-72 shrink-0 bg-white/90 dark:bg-slate-800/90 rounded-xl p-3.5 border border-[#8A1F31]/15 dark:border-slate-700">
            <div className="flex items-center justify-between text-xs font-bold text-[#1B1B1F] dark:text-slate-200 mb-2">
              <span>
                {isMy
                  ? `${totalSteps} ဆင့်တွင် ${completedCount} ဆင့် ပြီးစီး (${pct}%)`
                  : `${completedCount} of ${totalSteps} completed (${pct}%)`}
              </span>
              {saving && (
                <span className="text-[11px] text-[#8A1F31] dark:text-amber-300">
                  {isMy ? 'သိမ်းနေသည်...' : 'Saving...'}
                </span>
              )}
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#8A1F31]/10 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-[#8A1F31] transition-all duration-300 rounded-full"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Row of 6 step tabs (mobile sideways scroll) */}
        <div className="mt-6 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {steps.map((step, idx) => {
            const isCurrent = idx === safeIndex;
            const isDone = completedIds.includes(step.id);
            const tabLabel = isMy ? step.tabNameMy || step.tabNameEn : step.tabNameEn;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`group flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all shrink-0 border ${
                  isCurrent
                    ? 'bg-[#8A1F31] text-white border-[#8A1F31] shadow-sm'
                    : isDone
                    ? 'bg-white dark:bg-slate-800 text-[#1B1B1F] dark:text-slate-100 border-emerald-500/40 hover:border-[#8A1F31]'
                    : 'bg-white/80 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-[#8A1F31]/15 dark:border-slate-700 hover:bg-white'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-extrabold ${
                    isCurrent
                      ? 'bg-[#FFD23F] text-[#1B1B1F]'
                      : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#FFF2EC] dark:bg-slate-700 text-[#8A1F31] dark:text-slate-200'
                  }`}
                >
                  {isDone ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : idx + 1}
                </span>
                <span>{tabLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Celebration Banner when 6/6 (or 5/5) completed */}
      {allDone && (
        <div className="rounded-2xl border-2 border-[#FFD23F] bg-gradient-to-r from-[#8A1F31] to-[#6B1624] text-white p-5 sm:p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#FFD23F] text-[#1B1B1F] flex items-center justify-center shrink-0 shadow">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#FFD23F]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {isMy
                    ? `${totalSteps}/${totalSteps} အဆင့်လုံး ပြီးမြောက်ပါပြီ!`
                    : `ALL ${totalSteps}/${totalSteps} STEPS COMPLETED!`}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold mt-0.5">
                {isMy ? 'အဆင်သင့်ဖြစ်ပါပြီ! (You’re ready!)' : "You're ready!"}
              </h2>
              <p className="text-xs sm:text-sm text-white/85 mt-0.5">
                {isMy
                  ? 'သင်သည် Heinfinity English ပေါ်တယ်ကို ကျွမ်းကျင်စွာ အသုံးပြုနိုင်ပြီ ဖြစ်ပါသည်။ အချိန်မရွေး ဤလမ်းညွှန်သို့ ပြန်လာကြည့်နိုင်ပါသည်။'
                  : 'You have completed the full walkthrough. You can revisit any step here anytime from the sidebar or "?" Help button.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onNavigateToStepTarget(steps[0].targetTab, {
                id: steps[0].spotlightId,
                title: isMy ? steps[0].titleMy : steps[0].titleEn,
                text: isMy ? steps[0].spotlightTextMy : steps[0].spotlightTextEn,
              })
            }
            className="px-4 py-2.5 rounded-xl bg-[#FFD23F] text-[#1B1B1F] font-extrabold text-xs sm:text-sm hover:bg-amber-300 transition shrink-0"
          >
            {isMy ? 'ပေါ်တယ်သို့ စတင်အသုံးပြုရန် →' : 'Go to Portal →'}
          </button>
        </div>
      )}

      {/* Main Active Step Card */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#FFF2EC] dark:bg-[#8A1F31]/20 border border-[#8A1F31]/20 text-[#8A1F31] dark:text-amber-300 flex items-center justify-center shrink-0">
              {renderStepIcon(currentStep.iconName, 'w-7 h-7')}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-[#8A1F31]/10 dark:bg-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300 text-xs font-extrabold">
                  {isMy
                    ? `အဆင့် ${safeIndex + 1} / ${totalSteps}`
                    : `Step ${safeIndex + 1} of ${totalSteps}`}
                </span>
                <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold">
                  ~{currentStep.estimatedMinutes || 1} {isMy ? 'မိနစ်' : 'min'}
                </span>
                {isCurrentDone && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200 dark:border-emerald-800">
                    <Check className="w-3.5 h-3.5" />
                    {isMy ? 'ပြီးစီးပြီ' : 'Completed'}
                  </span>
                )}
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#1B1B1F] dark:text-white mt-2">
                {isMy ? currentStep.titleMy || currentStep.titleEn : currentStep.titleEn}
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-1">
                {isMy
                  ? currentStep.descriptionMy || currentStep.descriptionEn
                  : currentStep.descriptionEn}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onNavigateToStepTarget(currentStep.targetTab, {
                id: currentStep.spotlightId,
                title: isMy ? currentStep.titleMy || currentStep.titleEn : currentStep.titleEn,
                text: isMy
                  ? currentStep.spotlightTextMy || currentStep.spotlightTextEn
                  : currentStep.spotlightTextEn,
              })
            }
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white font-bold text-sm shadow-sm transition shrink-0"
          >
            <span>
              {isMy
                ? currentStep.openButtonLabelMy || currentStep.openButtonLabelEn
                : currentStep.openButtonLabelEn}
            </span>
          </button>
        </div>

        {/* 3 Small Numbered Mini-Cards (what to do) */}
        <div className="mt-6">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-3">
            {isMy ? 'ပြုလုပ်ရမည့် အချက် (၃) ချက်' : 'WHAT TO DO IN THIS STEP'}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {currentStep.miniCards.map((card, cIdx) => (
              <div
                key={cIdx}
                className="rounded-xl border border-[#8A1F31]/15 dark:border-slate-800 bg-[#FFF2EC]/50 dark:bg-slate-800/50 p-4 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center gap-2.5 mb-2">
                    <span className="w-6 h-6 rounded-lg bg-[#8A1F31] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                      {cIdx + 1}
                    </span>
                    <h3 className="font-bold text-sm text-[#1B1B1F] dark:text-white">
                      {isMy ? card.titleMy || card.titleEn : card.titleEn}
                    </h3>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isMy ? card.descMy || card.descEn : card.descEn}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* QUICK TIP FROM TR HEIN box */}
        <div className="mt-6 rounded-xl border-l-4 border-[#FFD23F] bg-[#FFF2EC] dark:bg-slate-800/90 p-4 sm:p-5 flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-[#FFD23F] text-[#1B1B1F] flex items-center justify-center shrink-0 mt-0.5">
            <Lightbulb className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-[#FFD23F]">
              {isMy ? 'ဆရာဟိန်း၏ အကြံပြုချက် (QUICK TIP FROM TR HEIN)' : 'QUICK TIP FROM TR HEIN'}
            </div>
            <p className="text-sm font-semibold text-[#1B1B1F] dark:text-slate-100 mt-1">
              “{isMy ? currentStep.tipMy || currentStep.tipEn : currentStep.tipEn}”
            </p>
          </div>
        </div>

        {/* Bottom Step Controls */}
        <div className="mt-7 pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={safeIndex === 0}
            onClick={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isMy ? '← ရှေ့အဆင့်' : '← Previous step'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleToggleStepDone(currentStep.id, false)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold border transition ${
                isCurrentDone
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-800 border-[#8A1F31]/30 text-[#8A1F31] dark:text-amber-300 hover:bg-[#FFF2EC]'
              }`}
            >
              <Check className="w-4 h-4" />
              <span>
                {isCurrentDone
                  ? isMy
                    ? '✓ ပြီးစီးကြောင်း မှတ်ထားပြီး'
                    : '✓ Step marked done'
                  : isMy
                  ? '✓ ဤအဆင့် ပြီးစီးကြောင်း မှတ်ရန်'
                  : '✓ Mark step done'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleToggleStepDone(currentStep.id, true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs sm:text-sm font-bold shadow-sm transition"
            >
              <span>
                {safeIndex < totalSteps - 1
                  ? isMy
                    ? 'ပြီးစီး & နောက်တစ်ဆင့် →'
                    : 'Done & next step →'
                  : isMy
                  ? '✓ အားလုံး ပြီးစီးပြီ!'
                  : '✓ Finish walkthrough'}
              </span>
              {safeIndex < totalSteps - 1 && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// First Sign-In Tour Popup ("New here? Take the 2-minute tour")
// ==========================================

interface FirstSignInTourModalProps {
  profile: UserProfile | null;
  role: GuidePortalRole;
  customGuides?: GuidesSettingsDoc | null;
  onStartTour: () => void;
  onProgressUpdated?: (nextProgress: UserGuideProgress) => void;
}

export const FirstSignInTourModal: React.FC<FirstSignInTourModalProps> = ({
  profile,
  role,
  customGuides,
  onStartTour,
  onProgressUpdated,
}) => {
  const { lang } = useTranslation();
  const isMy = lang === 'my';
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!profile || !profile.uid) return;
    const sessionKey = `heinfinity_tour_prompted_${profile.uid}`;
    try {
      if (sessionStorage.getItem(sessionKey)) return;
    } catch {
      // Ignore Safari Private Browsing / restricted storage errors
    }

    const gp = profile.guideProgress;
    const badge = computeGuideBadgeText(role, gp, customGuides);
    if (badge.isFinished || gp?.tourFinished || gp?.tourPermanentlyDismissed) {
      return;
    }
    const dismissCount = gp?.tourDismissCount || 0;
    if (dismissCount >= 3) {
      return;
    }
    if ((gp?.completedStepIds || []).length === 0) {
      setVisible(true);
    }
  }, [profile, role, customGuides]);

  if (!visible || !profile) return null;

  const dismissCount = profile.guideProgress?.tourDismissCount || 0;

  const handleStart = async () => {
    try {
      sessionStorage.setItem(`heinfinity_tour_prompted_${profile.uid}`, '1');
    } catch {
      // Ignore storage error
    }
    setVisible(false);
    onStartTour();
  };

  const handleLater = async () => {
    try {
      sessionStorage.setItem(`heinfinity_tour_prompted_${profile.uid}`, '1');
    } catch {
      // Ignore storage error
    }
    setVisible(false);
    const nextCount = dismissCount + 1;
    const nextProgress: UserGuideProgress = {
      ...(profile.guideProgress || { completedStepIds: [] }),
      tourDismissCount: nextCount,
      tourPermanentlyDismissed: nextCount >= 3,
      updatedAt: new Date().toISOString(),
    };
    onProgressUpdated?.(nextProgress);
    if (!profile.uid.startsWith('demo_')) {
      await saveUserGuideProgress(profile.uid, nextProgress);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#FFF2EC] dark:bg-slate-900 border-2 border-[#8A1F31] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#8A1F31] text-white text-xs font-bold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5 text-[#FFD23F]" />
            <span>{isMy ? 'ကြိုဆိုပါသည်' : 'WELCOME TO HEINFINITY'}</span>
          </div>
          <button
            type="button"
            onClick={handleLater}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <h3 className="text-xl font-extrabold text-[#1B1B1F] dark:text-white mt-4">
          {isMy
            ? 'အသစ်ရောက်ရှိလာပါသလား? ၂ မိနစ် လမ်းညွှန်ကို ကြည့်ရှုပါ'
            : 'New here? Take the 2-minute tour'}
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
          {isMy
            ? 'Heinfinity English ပေါ်တယ်ကို အလွယ်တကူ အသုံးပြုနိုင်ရန် အဆင့် (၆) ဆင့် လမ်းညွှန်ဖြင့် စတင်လိုက်ပါ။'
            : 'Learn how to use your portal in 6 quick steps with tips from Teacher Hein.'}
        </p>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleLater}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 hover:bg-white/60 transition"
          >
            {isMy ? 'နောက်မှ (Later)' : 'Later'}
          </button>
          <button
            type="button"
            onClick={handleStart}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs sm:text-sm font-extrabold shadow-sm transition"
          >
            <Sparkles className="w-4 h-4 text-[#FFD23F]" />
            <span>{isMy ? 'လမ်းညွှန် စတင်မည် (Start tour)' : 'Start tour'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// Spotlight Tooltip Banner when user clicks "Open [page] →"
// ==========================================

export interface ActiveSpotlight {
  id: string;
  title: string;
  text: string;
}

interface SpotlightTooltipBannerProps {
  spotlight?: ActiveSpotlight | null;
  title?: string;
  text?: string;
  onBackToGuide: () => void;
  onDismiss: () => void;
}

export const SpotlightTooltipBanner: React.FC<SpotlightTooltipBannerProps> = ({
  spotlight,
  title,
  text,
  onBackToGuide,
  onDismiss,
}) => {
  const { lang } = useTranslation();
  const isMy = lang === 'my';
  const resolvedSpotlight: ActiveSpotlight | null =
    spotlight || (title || text ? { id: '', title: title || '', text: text || '' } : null);

  useEffect(() => {
    if (!resolvedSpotlight?.id) return;
    const el = document.getElementById(resolvedSpotlight.id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-4', 'ring-[#FFD23F]', 'ring-offset-2', 'transition-all');
      return () => {
        el.classList.remove('ring-4', 'ring-[#FFD23F]', 'ring-offset-2', 'transition-all');
      };
    }
  }, [resolvedSpotlight]);

  if (!resolvedSpotlight) return null;

  return (
    <div className="mb-5 rounded-2xl border-2 border-[#FFD23F] bg-[#8A1F31] text-white p-4 sm:p-5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3.5">
        <div className="w-10 h-10 rounded-xl bg-[#FFD23F] text-[#1B1B1F] flex items-center justify-center shrink-0 mt-0.5">
          <Sparkles className="w-5 h-5" />
        </div>
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#FFD23F]">
            {isMy ? 'လမ်းညွှန် အညွှန်း (WALKTHROUGH SPOTLIGHT)' : 'WALKTHROUGH SPOTLIGHT'} ·{' '}
            {resolvedSpotlight.title}
          </div>
          <p className="text-sm font-semibold text-white mt-0.5">{resolvedSpotlight.text}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onBackToGuide}
          className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition"
        >
          {isMy ? '← လမ်းညွှန်သို့ ပြန်သွားရန်' : '← Back to Guide'}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="px-4 py-2 rounded-xl bg-[#FFD23F] hover:bg-amber-300 text-[#1B1B1F] text-xs font-extrabold transition"
        >
          {isMy ? 'နားလည်ပါပြီ ✓' : 'Got it ✓'}
        </button>
      </div>
    </div>
  );
};

// ==========================================
// Owner Settings › "How to use guides" Editor
// ==========================================

interface GuidesSettingsEditorProps {
  actor?: { uid: string; email: string; role: string };
}

export const GuidesSettingsEditor: React.FC<GuidesSettingsEditorProps> = ({ actor }) => {
  const { lang } = useTranslation();
  const isMy = lang === 'my';

  const [selectedRole, setSelectedRole] = useState<GuidePortalRole>('student');
  const [roleGuides, setRoleGuides] = useState<Record<GuidePortalRole, GuideStepConfig[]>>(
    DEFAULT_ROLE_GUIDES
  );
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState('');

  useEffect(() => {
    let mounted = true;
    getGuidesSettings().then((doc) => {
      if (mounted && doc?.roleGuides) {
        setRoleGuides({
          student:
            doc.roleGuides.student?.length > 0
              ? doc.roleGuides.student
              : DEFAULT_ROLE_GUIDES.student,
          teacher:
            doc.roleGuides.teacher?.length > 0
              ? doc.roleGuides.teacher
              : DEFAULT_ROLE_GUIDES.teacher,
          owner:
            doc.roleGuides.owner?.length > 0
              ? doc.roleGuides.owner
              : DEFAULT_ROLE_GUIDES.owner,
          guardian:
            doc.roleGuides.guardian?.length > 0
              ? doc.roleGuides.guardian
              : DEFAULT_ROLE_GUIDES.guardian,
        });
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const currentRoleSteps = useMemo(
    () =>
      [...(roleGuides[selectedRole] || DEFAULT_ROLE_GUIDES[selectedRole])].sort(
        (a, b) => (a.order || 0) - (b.order || 0)
      ),
    [roleGuides, selectedRole]
  );

  const updateStepField = (
    stepId: string,
    patch: Partial<GuideStepConfig>
  ) => {
    setRoleGuides((prev) => ({
      ...prev,
      [selectedRole]: (prev[selectedRole] || []).map((s) =>
        s.id === stepId ? { ...s, ...patch } : s
      ),
    }));
  };

  const updateMiniCardField = (
    stepId: string,
    cardIdx: number,
    patch: Partial<GuideMiniCard>
  ) => {
    setRoleGuides((prev) => ({
      ...prev,
      [selectedRole]: (prev[selectedRole] || []).map((s) => {
        if (s.id !== stepId) return s;
        const nextCards = [...s.miniCards] as [
          GuideMiniCard,
          GuideMiniCard,
          GuideMiniCard
        ];
        nextCards[cardIdx] = { ...nextCards[cardIdx], ...patch };
        return { ...s, miniCards: nextCards };
      }),
    }));
  };

  const moveStepOrder = (idx: number, dir: -1 | 1) => {
    const list = [...currentRoleSteps];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = temp;
    const reordered = list.map((s, i) => ({ ...s, order: i + 1 }));
    setRoleGuides((prev) => ({ ...prev, [selectedRole]: reordered }));
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedBanner('');
    try {
      await saveGuidesSettings(
        {
          roleGuides,
          updatedAt: new Date().toISOString(),
        },
        actor
      );
      setSavedBanner(
        isMy
          ? 'အသုံးပြုနည်း လမ်းညွှန်များကို သိမ်းဆည်းပြီးပါပြီ။'
          : 'Saved "How to use" walkthrough guides for all roles.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    setRoleGuides(DEFAULT_ROLE_GUIDES);
    setSaving(true);
    try {
      await saveGuidesSettings(
        {
          roleGuides: DEFAULT_ROLE_GUIDES,
          updatedAt: new Date().toISOString(),
        },
        actor
      );
      setSavedBanner(
        isMy
          ? 'လမ်းညွှန်အားလုံးကို မူလအတိုင်း ပြန်လည်သတ်မှတ်ပြီးပါပြီ။'
          : 'Reset all role guides to Teacher Hein defaults.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#8A1F31] dark:text-amber-300">
            <HelpCircle className="w-4 h-4" />
            <span>{isMy ? 'အသုံးပြုနည်း လမ်းညွှန် ပြင်ဆင်ရန်' : 'HOW TO USE GUIDES (SETTINGS/GUIDES)'}</span>
          </div>
          <h3 className="text-lg font-extrabold text-[#1B1B1F] dark:text-white mt-1">
            {isMy
              ? 'ကဏ္ဍအလိုက် အဆင့် (၆) ဆင့် လမ်းညွှန်များ စိတ်ကြိုက်ပြင်ဆင်ခြင်း'
              : 'Customize Role Walkthrough Steps (EN + မြန်မာ)'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isMy
              ? 'ကျောင်းသား၊ ဆရာ၊ အုပ်ချုပ်သူနှင့် မိဘ ပေါ်တယ်များအတွက် လမ်းညွှန်ခေါင်းစဉ်၊ အချက်အလက်နှင့် ဆရာဟိန်း၏ အကြံပြုချက်များကို ပြင်ဆင်နိုင်ပါသည်။'
              : 'Edit step titles, descriptions, 3 mini-cards, and Quick Tips for Student, Teacher, Owner/Admin, and Parent guides. Reorder or hide steps anytime.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetToDefault}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isMy ? 'မူလအတိုင်း ပြန်ထားရန်' : 'Reset to default'}</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8A1F31] hover:bg-[#701827] text-white text-xs font-bold shadow-sm transition"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? (isMy ? 'သိမ်းနေသည်...' : 'Saving...') : isMy ? 'သိမ်းဆည်းရန်' : 'Save Guides'}</span>
          </button>
        </div>
      </div>

      {savedBanner && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-200">
          {savedBanner}
        </div>
      )}

      {/* Role Selector Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'student', label: 'Student Guide (6 steps)' },
            { id: 'teacher', label: 'Teacher Guide (6 steps)' },
            { id: 'owner', label: 'Owner / Admin Guide (6 steps)' },
            { id: 'guardian', label: 'Parent Guide (5 steps)' },
          ] as { id: GuidePortalRole; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSelectedRole(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
              selectedRole === tab.id
                ? 'bg-[#8A1F31] text-white'
                : 'bg-[#FFF2EC] dark:bg-slate-800 text-[#1B1B1F] dark:text-slate-200 hover:bg-[#8A1F31]/10'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Step Editors */}
      <div className="space-y-4">
        {currentRoleSteps.map((step, idx) => (
          <div
            key={step.id}
            className={`rounded-xl border p-4 space-y-4 ${
              step.hidden
                ? 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 opacity-65'
                : 'border-[#8A1F31]/20 dark:border-slate-700 bg-[#FFF2EC]/30 dark:bg-slate-800/50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-[#8A1F31] text-white text-xs font-extrabold flex items-center justify-center">
                  {idx + 1}
                </span>
                <span className="font-extrabold text-sm text-[#1B1B1F] dark:text-white">
                  {step.titleEn} / {step.titleMy}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveStepOrder(idx, -1)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold disabled:opacity-40"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={idx === currentRoleSteps.length - 1}
                  onClick={() => moveStepOrder(idx, 1)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold disabled:opacity-40"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => updateStepField(step.id, { hidden: !step.hidden })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  {step.hidden ? (
                    <>
                      <Eye className="w-3.5 h-3.5" /> Show
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5" /> Hide
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Step Title (EN)
                </label>
                <input
                  type="text"
                  value={step.titleEn}
                  onChange={(e) =>
                    updateStepField(step.id, {
                      titleEn: e.target.value,
                      tabNameEn: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Step Title (မြန်မာ)
                </label>
                <input
                  type="text"
                  value={step.titleMy}
                  onChange={(e) =>
                    updateStepField(step.id, {
                      titleMy: e.target.value,
                      tabNameMy: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Description (EN)
                </label>
                <input
                  type="text"
                  value={step.descriptionEn}
                  onChange={(e) =>
                    updateStepField(step.id, { descriptionEn: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Description (မြန်မာ)
                </label>
                <input
                  type="text"
                  value={step.descriptionMy}
                  onChange={(e) =>
                    updateStepField(step.id, { descriptionMy: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Quick Tip from Tr Hein (EN)
                </label>
                <input
                  type="text"
                  value={step.tipEn}
                  onChange={(e) => updateStepField(step.id, { tipEn: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Quick Tip from Tr Hein (မြန်မာ)
                </label>
                <input
                  type="text"
                  value={step.tipMy}
                  onChange={(e) => updateStepField(step.id, { tipMy: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
              {step.miniCards.map((mc, cIdx) => (
                <div
                  key={cIdx}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-2"
                >
                  <div className="text-[11px] font-extrabold text-[#8A1F31] dark:text-amber-300">
                    Mini-Card #{cIdx + 1}
                  </div>
                  <input
                    type="text"
                    value={mc.titleEn}
                    onChange={(e) =>
                      updateMiniCardField(step.id, cIdx, { titleEn: e.target.value })
                    }
                    placeholder="Title (EN)"
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={mc.titleMy}
                    onChange={(e) =>
                      updateMiniCardField(step.id, cIdx, { titleMy: e.target.value })
                    }
                    placeholder="Title (မြန်မာ)"
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs font-bold"
                  />
                  <textarea
                    rows={2}
                    value={mc.descEn}
                    onChange={(e) =>
                      updateMiniCardField(step.id, cIdx, { descEn: e.target.value })
                    }
                    placeholder="Details (EN)"
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px]"
                  />
                  <textarea
                    rows={2}
                    value={mc.descMy}
                    onChange={(e) =>
                      updateMiniCardField(step.id, cIdx, { descMy: e.target.value })
                    }
                    placeholder="Details (မြန်မာ)"
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px]"
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
