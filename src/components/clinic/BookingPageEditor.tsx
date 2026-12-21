'use client'

import React from 'react'
import { BookingPageConfig, COLOR_PALETTES } from '@/lib/booking-page-config'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { useLanguage } from '@/context/LanguageContext'
import {
  Palette,
  Layout,
  Type,
  ShieldCheck,
  Eye,
  Sliders,
  CheckCircle2,
  Sparkles
} from 'lucide-react'

export interface BookingPageEditorProps {
  value: BookingPageConfig
  onChange: (value: BookingPageConfig) => void
}

export function BookingPageEditor({ value, onChange }: BookingPageEditorProps) {
  const { isRtl, dir } = useLanguage()
  const updateField = <K extends keyof BookingPageConfig>(field: K, val: BookingPageConfig[K]) => {
    onChange({
      ...value,
      [field]: val
    })
  }

  const updateTrustAr = (index: number, text: string) => {
    const list = [...(value.trustAr || [])]
    list[index] = text
    updateField('trustAr', list)
  }

  const updateTrustEn = (index: number, text: string) => {
    const list = [...(value.trustEn || [])]
    list[index] = text
    updateField('trustEn', list)
  }

  return (
    <div className="space-y-6" dir={dir}>
      {/* 1. Header Banner */}
      <div className="yalla-card p-6 border-b border-border space-y-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-primary" />
          <h2 className="text-base font-black text-foreground">{isRtl ? 'محرر صفحة حجز المريض الحية' : 'Live Patient Booking Page Editor'}</h2>
          <Badge className="bg-primary/10 text-primary border-primary/20 text-[0.625rem] font-bold">
            Live Preview
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {isRtl ? 'تحكم بالكامل في تصميم وترتيب ونصوص وألوان صفحة الحجز العامة لمرضاك. التعديلات تظهر فوراً في المعاينة الحية على اليسار.' : 'Fully control the design, order, text and colors of your public booking page. Changes appear instantly in the live preview.'}
        </p>
      </div>

      {/* 2. Color Palettes */}
      <div className="yalla-card p-6 space-y-5">
        <div className="pb-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-sm text-foreground">{isRtl ? 'باليتات ألوان صفحة الحجز' : 'Booking Page Color Palettes'}</h3>
          </div>
          <span className="text-[0.6875rem] text-muted-foreground font-medium">{isRtl ? 'اختر للتطبيق الفوري' : 'Select to apply instantly'}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {COLOR_PALETTES.map((preset) => {
            const isSelected =
              value.primaryColor?.toLowerCase() === preset.primary.toLowerCase()
            return (
              <button
                key={preset.primary}
                type="button"
                onClick={() => {
                  onChange({
                    ...value,
                    primaryColor: preset.primary,
                    secondaryColor: preset.secondary
                  })
                }}
                className={`flex items-center justify-between p-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  isSelected
                    ? 'border-primary bg-primary/10 text-primary shadow-xs ring-1 ring-primary/30'
                    : 'border-border bg-card hover:bg-muted/50 text-foreground'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center -space-x-1 rtl:space-x-reverse">
                    <span
                      style={{ backgroundColor: preset.primary }}
                      className="w-5 h-5 rounded-full border-2 border-white dark:border-slate-800 shadow-2xs inline-block"
                    />
                    <span
                      style={{ backgroundColor: preset.secondary }}
                      className="w-4 h-4 rounded-full border-2 border-white dark:border-slate-800 shadow-2xs inline-block"
                    />
                  </div>
                  <span>{isRtl ? preset.label : preset.labelEn || preset.label}</span>
                </div>
                {isSelected && <CheckCircle2 className="w-4 h-4 text-primary" />}
              </button>
            )
          })}
        </div>

        {/* Custom hex colors */}
        <div className="pt-3 border-t border-border grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'اللون الأساسي المخصص' : 'Custom primary color'}</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={value.primaryColor || '#087CF4'}
                onChange={(e) => updateField('primaryColor', e.target.value)}
                className="w-9 h-9 rounded-xl cursor-pointer border border-border p-0.5 bg-background shrink-0"
              />
              <Input
                value={value.primaryColor || '#087CF4'}
                onChange={(e) => updateField('primaryColor', e.target.value)}
                className="h-9 text-xs rounded-xl font-mono text-left"
                dir="ltr"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'اللون الثانوي المخصص' : 'Custom secondary color'}</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={value.secondaryColor || '#0284C7'}
                onChange={(e) => updateField('secondaryColor', e.target.value)}
                className="w-9 h-9 rounded-xl cursor-pointer border border-border p-0.5 bg-background shrink-0"
              />
              <Input
                value={value.secondaryColor || '#0284C7'}
                onChange={(e) => updateField('secondaryColor', e.target.value)}
                className="h-9 text-xs rounded-xl font-mono text-left"
                dir="ltr"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Hero Layout (Doctor First vs Copy First) */}
      <div className="yalla-card p-6 space-y-4">
        <div className="pb-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layout className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-sm text-foreground">{isRtl ? 'نمط عرض واجهة الهيرو (Hero Layout)' : 'Hero Layout'}</h3>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => updateField('heroLayout', 'doctor_first')}
            className={`p-3.5 rounded-2xl border text-start transition-all cursor-pointer ${
              value.heroLayout === 'doctor_first'
                ? 'border-primary bg-primary/10 ring-1 ring-primary/30 text-primary'
                : 'border-border bg-card hover:bg-muted/40 text-foreground'
            }`}
          >
            <div className="font-black text-xs mb-1">{isRtl ? 'صورة الطبيب أولاً' : 'Doctor photo first'}</div>
            <p className="text-[0.6875rem] text-muted-foreground leading-normal">
              {isRtl ? 'إبراز صورة وهوية الطبيب في صدارة واجهة الموبايل والكمبيوتر لتعزيز الثقة الفورية.' : 'Feature the doctor\'s photo and identity at the top on mobile and desktop to build instant trust.'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => updateField('heroLayout', 'copy_first')}
            className={`p-3.5 rounded-2xl border text-start transition-all cursor-pointer ${
              value.heroLayout === 'copy_first'
                ? 'border-primary bg-primary/10 ring-1 ring-primary/30 text-primary'
                : 'border-border bg-card hover:bg-muted/40 text-foreground'
            }`}
          >
            <div className="font-black text-xs mb-1">{isRtl ? 'عنوان العيادة والوصف أولاً' : 'Clinic title & description first'}</div>
            <p className="text-[0.6875rem] text-muted-foreground leading-normal">
              {isRtl ? 'إبراز اسم العيادة والتخصص والخدمات مباشرة قبل بطاقة الطبيب.' : 'Highlight the clinic name, specialty and services before the doctor\'s card.'}
            </p>
          </button>
        </div>
      </div>

      {/* 4. Headlines & Descriptions (Arabic & English) */}
      <div className="yalla-card p-6 space-y-4">
        <div className="pb-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Type className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-sm text-foreground">{isRtl ? 'العناوين والشارات الترويجية' : 'Headings & Promo Badges'}</h3>
          </div>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'العنوان الرئيسي (عربي)' : 'Main heading (Arabic)'}</Label>
              <Input
                value={value.headlineAr || ''}
                onChange={(e) => updateField('headlineAr', e.target.value)}
                placeholder="مثال: احجز موعدك الآن"
                className="h-10 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-foreground">Main Headline (English)</Label>
              <Input
                value={value.headlineEn || ''}
                onChange={(e) => updateField('headlineEn', e.target.value)}
                placeholder="e.g. Book Your Appointment"
                className="h-10 text-xs rounded-xl text-left"
                dir="ltr"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'الشارة الترويجية (Badge عربي)' : 'Promo badge (Arabic)'}</Label>
              <Input
                value={value.badgeAr || ''}
                onChange={(e) => updateField('badgeAr', e.target.value)}
                placeholder="رعاية صحية أفضل.. بخطوة أسهل"
                className="h-10 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-foreground">Hero Badge (English)</Label>
              <Input
                value={value.badgeEn || ''}
                onChange={(e) => updateField('badgeEn', e.target.value)}
                placeholder="Better Healthcare.. In One Easy Step"
                className="h-10 text-xs rounded-xl text-left"
                dir="ltr"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 5. Custom Button Labels */}
      <div className="yalla-card p-6 space-y-4">
        <div className="pb-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-sm text-foreground">{isRtl ? 'نصوص الأزرار والتنقل (عربي وإنجليزي)' : 'Button & Navigation Text (Arabic and English)'}</h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'زر حجز الموعد (عربي)' : 'Book button (Arabic)'}</Label>
            <Input
              value={value.bookLabelAr || ''}
              onChange={(e) => updateField('bookLabelAr', e.target.value)}
              placeholder="حجز موعد الآن"
              className="h-9 text-xs rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">Booking Button (English)</Label>
            <Input
              value={value.bookLabelEn || ''}
              onChange={(e) => updateField('bookLabelEn', e.target.value)}
              placeholder="Book Appointment"
              className="h-9 text-xs rounded-xl text-left"
              dir="ltr"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'زر متابعة الدور (عربي)' : 'Track queue button (Arabic)'}</Label>
            <Input
              value={value.trackLabelAr || ''}
              onChange={(e) => updateField('trackLabelAr', e.target.value)}
              placeholder="تابع دورك"
              className="h-9 text-xs rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">Track Queue (English)</Label>
            <Input
              value={value.trackLabelEn || ''}
              onChange={(e) => updateField('trackLabelEn', e.target.value)}
              placeholder="Track Queue"
              className="h-9 text-xs rounded-xl text-left"
              dir="ltr"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'زر بوابة المريض (عربي)' : 'Patient portal button (Arabic)'}</Label>
            <Input
              value={value.portalLabelAr || ''}
              onChange={(e) => updateField('portalLabelAr', e.target.value)}
              placeholder="بوابة المريض"
              className="h-9 text-xs rounded-xl"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[0.6875rem] font-bold text-muted-foreground">Patient Portal (English)</Label>
            <Input
              value={value.portalLabelEn || ''}
              onChange={(e) => updateField('portalLabelEn', e.target.value)}
              placeholder="Patient Portal"
              className="h-9 text-xs rounded-xl text-left"
              dir="ltr"
            />
          </div>
        </div>
      </div>

      {/* 6. Section Visibility Switches */}
      <div className="yalla-card p-6 space-y-4">
        <div className="pb-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Eye className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-sm text-foreground">{isRtl ? 'خيارات إظهار وإخفاء أقسام الصفحة' : 'Show / Hide Page Sections'}</h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'قسم الخدمات والأسعار' : 'Services & prices section'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'عرض بطاقات الكشوفات والأسعار' : 'Show visit types and price cards'}</p>
            </div>
            <Switch
              checked={value.showServices !== false}
              onCheckedChange={(checked) => updateField('showServices', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'قسم الخريطة وموقع العيادة' : 'Map & location section'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'خريطة تفاعلية وزر الاتجاهات' : 'Interactive map and directions button'}</p>
            </div>
            <Switch
              checked={value.showLocation !== false}
              onCheckedChange={(checked) => updateField('showLocation', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'قسم فروع العيادة' : 'Clinic branches section'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'عرض قائمة الفروع المتعددة' : 'Show the list of branches'}</p>
            </div>
            <Switch
              checked={value.showBranches !== false}
              onCheckedChange={(checked) => updateField('showBranches', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'قسم التواصل وساعات العمل' : 'Contact & working hours section'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'أرقام الهواتف وأوقات الدوام' : 'Phone numbers and opening hours'}</p>
            </div>
            <Switch
              checked={value.showContact !== false}
              onCheckedChange={(checked) => updateField('showContact', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'صورة الطبيب الشخصية' : 'Doctor\'s photo'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'إظهار بطاقة صورة الطبيب في الهيرو' : 'Show the doctor\'s photo card in the hero'}</p>
            </div>
            <Switch
              checked={value.showDoctorPhoto !== false}
              onCheckedChange={(checked) => updateField('showDoctorPhoto', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'تقييم المرضى' : 'Patient rating'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'عرض النجوم ومتوسط تقييم العيادة' : 'Show stars and the clinic\'s average rating'}</p>
            </div>
            <Switch
              checked={value.showRating !== false}
              onCheckedChange={(checked) => updateField('showRating', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'سنوات الخبرة الطبية' : 'Years of experience'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'شارة سنوات الممارسة في الهيرو' : 'Years-of-practice badge in the hero'}</p>
            </div>
            <Switch
              checked={value.showExperience !== false}
              onCheckedChange={(checked) => updateField('showExperience', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'شارات الثقة والجودة (Trust Badges)' : 'Trust Badges'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'شريط مميزات العيادة تحت الهيرو' : 'Clinic highlights strip under the hero'}</p>
            </div>
            <Switch
              checked={value.showTrust !== false}
              onCheckedChange={(checked) => updateField('showTrust', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'زر متابعة الدور السريع' : 'Quick queue tracking button'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'إتاحة الاستعلام عن الدور المباشر' : 'Allow live queue lookup'}</p>
            </div>
            <Switch
              checked={value.showQueueButton !== false}
              onCheckedChange={(checked) => updateField('showQueueButton', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'رابط بوابة المريض' : 'Patient portal link'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'زر الدخول لملف المريض والروشتات' : 'Button to access the patient file and prescriptions'}</p>
            </div>
            <Switch
              checked={value.showPatientPortal !== false}
              onCheckedChange={(checked) => updateField('showPatientPortal', checked)}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">{isRtl ? 'شريط التنقل العلوي (Header)' : 'Top navigation bar (Header)'}</Label>
              <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'روابط الانتقال السريع في أعلى الصفحة' : 'Quick navigation links at the top of the page'}</p>
            </div>
            <Switch
              checked={value.showHeaderNavigation !== false}
              onCheckedChange={(checked) => updateField('showHeaderNavigation', checked)}
            />
          </div>
        </div>
      </div>

      {/* 7. Trust Badges Customization */}
      <div className="yalla-card p-6 space-y-4">
        <div className="pb-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-sm text-foreground">{isRtl ? 'تخصيص شارات الثقة والجودة (4 شارات)' : 'Customize Trust Badges (4 badges)'}</h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(value.trustAr || ['دقة في المواعيد', 'تقييمات موثقة', 'خدمة متميزة', 'خصوصية وأمان']).slice(0, 4).map((badgeText, idx) => (
            <div key={idx} className="p-3.5 rounded-2xl border border-border bg-card space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-primary">{isRtl ? 'شارة' : 'Badge'} #{idx + 1}</span>
              </div>
              <div className="space-y-1">
                <Label className="text-[0.625rem] text-muted-foreground font-bold">{isRtl ? 'النص العربي' : 'Arabic text'}</Label>
                <Input
                  value={badgeText || ''}
                  onChange={(e) => updateTrustAr(idx, e.target.value)}
                  placeholder="عنوان الشارة بالعربية"
                  className="h-8 text-xs rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.625rem] text-muted-foreground font-bold">English Text</Label>
                <Input
                  value={value.trustEn?.[idx] || ''}
                  onChange={(e) => updateTrustEn(idx, e.target.value)}
                  placeholder="Badge text in English"
                  className="h-8 text-xs rounded-lg text-left"
                  dir="ltr"
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default BookingPageEditor
