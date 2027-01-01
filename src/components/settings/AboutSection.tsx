import { Info } from 'lucide-react';
import { Card } from '@/components/ui';
import { LtrValue } from '@/components/LtrValue';
import { SectionTitle } from '@/components/settings/SectionTitle';
import { getAppVersion } from '@/utils/appVersion';

export function AboutSection() {
  return (
    <>
      {/* About Application */}
      <section className="space-y-2">
        <SectionTitle icon={<Info size={20} />} title="عن التطبيق" />
        <Card className="border border-primary-200/80 dark:border-primary-800/80 shadow-md space-y-2 text-xs md:text-sm text-gray-600 dark:text-gray-300">
          <p className="font-bold text-sm text-primary-900 dark:text-primary-50">قُرّة — رفيق القرآن والعبادة اليومية</p>
          <p>يعمل بدون إنترنت بعد تحميل المحتوى مرة واحدة. تُحفظ بياناتك على جهازك وتُزامَن تلقائياً بعد تسجيل الدخول؛ ويُحصى فتح التطبيق بمعرّف جهاز مجهول.</p>
          <p className="pt-2 text-[0.6875rem] text-gray-400 dark:text-gray-500 border-t border-primary-100 dark:border-primary-800/50">
            الإصدار{'\u00a0'}
            <LtrValue>{getAppVersion()}</LtrValue>
            {'\u00a0'}• جميع الحقوق محفوظة
          </p>
        </Card>
      </section>
    </>
  );
}
