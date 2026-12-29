import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Plus,
  Send,
  ShieldCheck,
} from 'lucide-react';

interface ExamTeacherGuideViewProps {
  onBack: () => void;
  onStartNewExam: () => void;
}

const STEPS_EN = [
  {
    num: 1,
    title: 'Create your exam from a ready-made template',
    body: 'Click "+ New exam" on the Exams page. Pick Quick Practice (10 questions), Unit Progress Test (50 points), Mid-Term / Final (100 points), Copy an exam, or Blank. Type the title, choose the level, minutes, and pass mark.',
    buttonLabel: '+ New exam',
    tone: 'primary' as const,
  },
  {
    num: 2,
    title: 'Add questions one by one — or fast from a file',
    body: 'Pick a part on the left (Reading, Grammar, Vocabulary, Listening, Essay) and click "Add question". Use "Save and add another" to move quickly. To add many questions at once, click "Import from file" or "Add from Question Bank".',
    buttonLabel: 'Add question',
    tone: 'primary' as const,
  },
  {
    num: 3,
    title: 'Add reading texts and test your listening audio',
    body: 'For Reading, write the passage once and connect several questions to it. For Listening, paste your audio link, enter the teacher-only transcript (students never see it), and click "Test audio" to make sure it plays.',
    buttonLabel: 'Test audio',
    tone: 'neutral' as const,
  },
  {
    num: 4,
    title: 'Check your exam for missing pieces',
    body: 'Click "Check" at the top of the editor. Fix any Red items (missing answers, wrong totals, or broken audio links). Yellow tips help you balance difficulty and mix A/B/C/D answer letters with one click.',
    buttonLabel: 'Check',
    tone: 'neutral' as const,
  },
  {
    num: 5,
    title: 'Preview as a student on phone, iPad, or computer',
    body: 'Click "Preview" to try your own exam just like a student. Switch between Phone, iPad, and Computer views, answer questions, and click "Submit preview" to see automatic marking without saving any fake results.',
    buttonLabel: 'Preview',
    tone: 'neutral' as const,
  },
  {
    num: 6,
    title: 'Finish and mark Ready',
    body: 'When all Red issues are fixed, click "Finish". Your exam moves from Draft to Ready so it can be assigned to a class.',
    buttonLabel: 'Finish',
    tone: 'primary' as const,
  },
  {
    num: 7,
    title: 'Assign to a class and check time zones',
    body: 'Click "Assign" on the exam card. Pick a class or same-level students, set open and close dates, and double-check the times shown in Jakarta, Myanmar, and the student’s own time before confirming.',
    buttonLabel: 'Assign',
    tone: 'primary' as const,
  },
  {
    num: 8,
    title: 'Watch live progress, mark essays, and return papers',
    body: 'Click "See progress" to add extra minutes, grant another attempt, or allow no camera for a student. After students submit, open the Marking tab to check auto-marks, grade essays, and return results.',
    buttonLabel: 'See progress',
    tone: 'neutral' as const,
  },
];

const STEPS_MY = [
  {
    num: 1,
    title: 'အသင့်ပြင်ထားတဲ့ ပုံစံနဲ့ စာမေးပွဲ စတင်ဖန်တီးပါ',
    body: 'စာမေးပွဲ စာမျက်နှာက "+ စာမေးပွဲအသစ်" ကို နှိပ်ပါ။ အမြန်လေ့ကျင့် (၁၀ ပုဒ်)၊ ယူနစ်စာမေးပွဲ (၅၀ မှတ်)၊ ကာလလယ်/အပြီးသတ် (၁၀၀ မှတ်)၊ ရှိပြီးသားကူးယူခြင်း သို့မဟုတ် အလွတ်ထဲက ရွေးပြီး ခေါင်းစဉ်၊ အဆင့်၊ မိနစ်နဲ့ အောင်မှတ် ရိုက်ထည့်ပါ။',
    buttonLabel: '+ စာမေးပွဲအသစ်',
    tone: 'primary' as const,
  },
  {
    num: 2,
    title: 'မေးခွန်းတွေ တစ်ပုဒ်ချင်းဖြစ်ဖြစ်၊ ဖိုင်နဲ့ဖြစ်ဖြစ် မြန်မြန်ထည့်ပါ',
    body: 'ဘယ်ဘက်က အပိုင်း (Reading, Grammar, Vocabulary, Listening, Essay) ကို ရွေးပြီး "မေးခွန်း ထည့်မည်" ကို နှိပ်ပါ။ "သိမ်းပြီး နောက်တစ်ပုဒ်ထည့်" နဲ့ ဆက်တိုက်ထည့်နိုင်ပါတယ်။ အများကြီးတစ်ခါတည်းထည့်ချင်ရင် "ဖိုင်မှ ထည့်မည်" သို့မဟုတ် "မေးခွန်းဘဏ်မှ ယူမည်" ကို သုံးပါ။',
    buttonLabel: 'မေးခွန်း ထည့်မည်',
    tone: 'primary' as const,
  },
  {
    num: 3,
    title: 'စာဖတ်စာပိုဒ်ထည့်ပြီး နားထောင်ရန် အသံဖိုင်ကို စမ်းနားထောင်ပါ',
    body: 'Reading အတွက် စာပိုဒ်ကို တစ်ခါတည်းရေးပြီး မေးခွန်းအများကြီးနဲ့ တွဲနိုင်ပါတယ်။ Listening အတွက် အသံဖိုင်လင့်ခ်ထည့်၊ ဆရာသာမြင်ရမယ့် စာသား (Transcript) ထည့်ပြီး "Test audio" နှိပ်စစ်ပါ။',
    buttonLabel: 'Test audio',
    tone: 'neutral' as const,
  },
  {
    num: 4,
    title: 'လိုအပ်ချက် ရှိမရှိ စစ်ဆေးပါ',
    body: 'အပေါ်ဘားက "စစ်ဆေးမည်" ကို နှိပ်ပါ။ အနီရောင်ပြထားတဲ့ အမှားတွေ (အဖြေမထည့်ရသေးတာ၊ အသံဖိုင်မဖွင့်တာ) ကို အရင်ပြင်ပါ။ အဝါရောင် အကြံပြုချက်တွေကနေ အဖြေ A/B/C/D တွေကို ခလုတ်တစ်ချက်တည်းနဲ့ မျှတအောင် ရောပေးနိုင်ပါတယ်။',
    buttonLabel: 'စစ်ဆေးမည်',
    tone: 'neutral' as const,
  },
  {
    num: 5,
    title: 'ဖုန်း၊ iPad နဲ့ ကွန်ပျူတာပေါ်မှာ ကျောင်းသားလို စမ်းကြည့်ပါ',
    body: '"ကျောင်းသားလို ကြည့်မည်" ကို နှိပ်ပြီး ကိုယ်တိုင်စမ်းဖြေကြည့်နိုင်ပါတယ်။ ဖုန်း၊ iPad၊ ကွန်ပျူတာ အရွယ်အစား ပြောင်းကြည့်နိုင်ပြီး အဖြေစစ်ကြည့်လို့ ရပါတယ်။ ဒေတာအတု လုံးဝ မသိမ်းပါဘူး။',
    buttonLabel: 'ကျောင်းသားလို ကြည့်မည်',
    tone: 'neutral' as const,
  },
  {
    num: 6,
    title: 'အပြီးသတ်ပြီး အဆင်သင့် (Ready) လုပ်ပါ',
    body: 'အနီရောင် အမှား လုံးဝမရှိတော့ရင် "အပြီးသတ်မည်" ကို နှိပ်ပါ။ ဒါဆို စာမေးပွဲက အဆင်သင့်အခြေအနေ (Ready) ဖြစ်သွားပြီး အတန်းတွေကို ချပေးနိုင်ပါပြီ။',
    buttonLabel: 'အပြီးသတ်မည်',
    tone: 'primary' as const,
  },
  {
    num: 7,
    title: 'အတန်းကို ချပေးပြီး အချိန်ဇုန်တွေကို စစ်ပါ',
    body: 'စာမေးပွဲကတ်ပေါ်က "ချပေးမည်" ကို နှိပ်ပါ။ အတန်း သို့မဟုတ် အဆင့်တူကျောင်းသားတွေ ရွေးပြီး ဖွင့်ချိန်/ပိတ်ချိန်ကို ဂျကာတာ၊ မြန်မာ နဲ့ ကျောင်းသားအချိန် ၃ မျိုးလုံး စစ်ပြီးမှ အတည်ပြုပါ။',
    buttonLabel: 'ချပေးမည်',
    tone: 'primary' as const,
  },
  {
    num: 8,
    title: 'ဖြေနေမှုကို ကြည့်ပြီး စာစီစာကုံး အမှတ်ပေး၊ အဖြေပြန်ပေးပါ',
    body: '"တိုးတက်မှုကြည့်ရန်" ကနေ မိနစ်တိုးပေးတာ၊ ထပ်ဖြေခွင့်ပေးတာ၊ ကင်မရာကင်းလွတ်ခွင့်ပေးတာတွေ လုပ်နိုင်ပါတယ်။ ကျောင်းသားတင်ပြီးရင် အမှတ်ပေးခြင်း (Marking) ထဲမှာ စာစီစာကုံးအမှတ်ပေးပြီး ရလဒ်ပြန်ပို့ပေးနိုင်ပါတယ်။',
    buttonLabel: 'တိုးတက်မှုကြည့်ရန်',
    tone: 'neutral' as const,
  },
];

export const ExamTeacherGuideView: React.FC<ExamTeacherGuideViewProps> = ({
  onBack,
  onStartNewExam,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';
  const steps = isMy ? STEPS_MY : STEPS_EN;

  const iconForStep = (num: number) => {
    switch (num) {
      case 1:
        return <Plus className="w-3.5 h-3.5" />;
      case 2:
        return <FileSpreadsheet className="w-3.5 h-3.5" />;
      case 4:
        return <ShieldCheck className="w-3.5 h-3.5" />;
      case 5:
        return <Eye className="w-3.5 h-3.5" />;
      case 6:
        return <CheckCircle2 className="w-3.5 h-3.5" />;
      case 7:
        return <Send className="w-3.5 h-3.5" />;
      default:
        return null;
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-xs font-medium text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            {isMy ? 'စာမေးပွဲများသို့ ပြန်သွားရန်' : 'Back to Exams'}
          </button>
          <div>
            <h2 className="text-lg font-semibold text-stone-900 dark:text-slate-100">
              {isMy ? 'စာမေးပွဲ ဖန်တီးနည်း လမ်းညွှန်' : 'How to make an exam'}
            </h2>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              {isMy
                ? 'အဆင့် ၈ ဆင့်ဖြင့် လွယ်ကူစွာ ဖန်တီး၊ စစ်ဆေးပြီး ကျောင်းသားများထံ ချပေးနိုင်ပါသည်။'
                : '8 short steps from blank template to marked student results.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onStartNewExam}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-xs font-medium min-h-[40px]"
        >
          <Plus className="w-4 h-4" />
          {isMy ? 'စာမေးပွဲအသစ် ဖန်တီးမည်' : 'New exam'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {steps.map((st) => (
          <div
            key={st.num}
            className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="text-xs font-semibold text-rose-800 dark:text-rose-300 tabular-nums">
                {isMy ? `အဆင့် ${st.num}` : `Step ${st.num}`}
              </div>
              <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100 leading-snug">
                {st.title}
              </h3>
              <p className="text-sm text-stone-600 dark:text-slate-300 leading-relaxed">
                {st.body}
              </p>
            </div>
            {/* Visual button mockup */}
            <div className="pt-3 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-[11px] text-stone-400">
                {isMy ? 'နှိပ်ရမည့်ခလုတ်' : 'Look for this button'}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
                  st.tone === 'primary'
                    ? 'bg-rose-800 text-white'
                    : 'border border-stone-300 dark:border-slate-600 bg-stone-50 dark:bg-slate-800 text-stone-800 dark:text-slate-200'
                }`}
              >
                {iconForStep(st.num)}
                {st.buttonLabel}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
