'use client'

import { use, useState, useEffect, useMemo } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import {
  Search, Pill, Star, Filter, Plus, FileSignature,
  Building2, Sparkles, Check, ChevronLeft, ChevronRight,
  RefreshCw, Loader2, Info, X
} from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
import type { DrugItem } from '@/lib/egyptian-drugs'
import { useEgyptianDrugs } from '@/hooks/useEgyptianDrugs'
import { canonicalDrugIdentifier, matchesDrugSearch, normalizeDrugKey } from '@/lib/drugUtils'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { drugCompanyLabel, drugFormLabel } from '@/lib/drugCompanyNames'

export default function DrugDirectoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug
  const { t, tDynamic, language, isRtl, dir } = useLanguage()

  // Load massive DB + daily updates using global hook
  const { drugs: apiDrugs, loading: isApiLoading, refresh: refreshDrugs } = useEgyptianDrugs()
  
  // Custom drugs added manually by the clinic (persisted to Firestore)
  const [customDrugs, setCustomDrugs] = useState<DrugItem[]>([])
  const [favoriteList, setFavoriteList] = useState<string[]>([])
  const [clinicId, setClinicId] = useState<string | null>(null)
  
  const [search, setSearch] = useState('')
  const [companyFilter, setCompanyFilter] = useState('ALL')
  const [formFilter, setFormFilter] = useState('ALL')
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(false)
  
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 20

  // Details Modal
  const [selectedDrug, setSelectedDrug] = useState<DrugItem | null>(null)

  // New Drug State
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isSubmittingDrug, setIsSubmittingDrug] = useState(false)
  const [newDrug, setNewDrug] = useState<Partial<DrugItem>>({
    name: '', activeIngredient: '', company: '', form: 'أقراص', price: 0
  })

  // Sync state & automatic daily trigger
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncingDrugName, setSyncingDrugName] = useState<string | null>(null)
  const [lastSyncDate, setLastSyncDate] = useState<string>('')
  const [syncStats, setSyncStats] = useState<{ added: number; updated: number; unchanged: number } | null>(null)

  // 1. Fetch clinic favorites & custom drugs from Firestore
  useEffect(() => {
    const fetchClinicData = async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/private-settings`, {
          cache: 'no-store', credentials: 'same-origin'
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok || !payload.clinic) throw new Error(serverMessage(payload.error, isRtl) || (isRtl ? 'تعذر تحميل أدوية العيادة' : 'Could not load clinic medicines'))
        const data = payload.clinic
        {
          setClinicId(data.id)
          if (Array.isArray(data.favorite_drugs)) {
            setFavoriteList(data.favorite_drugs)
          } else if (Array.isArray(data.favoriteDrugs)) {
            setFavoriteList(data.favoriteDrugs)
          }
          if (Array.isArray(data.custom_drugs)) {
            setCustomDrugs(data.custom_drugs)
          }
        }
      } catch (err) {
        console.error('Error fetching clinic drug settings:', err)
      }
    }
    fetchClinicData()
  }, [slug])

  // 2. Load latest official sync metadata and trigger update if needed
  useEffect(() => {
    const checkSyncStatus = async () => {
      try {
        const res = await fetch('/api/sync-daily-prices')
        if (res.ok) {
          const data = await res.json()
          if (data.lastSuccess) {
            setLastSyncDate(data.lastSuccess.cairoDate)
            setSyncStats({
              added: data.lastSuccess.addedCount || 0,
              updated: data.lastSuccess.priceChangedCount || 0,
              unchanged: data.lastSuccess.verifiedCount || 0
            })
          }
        }
      } catch (err) {
        console.warn('Could not load latest sync status:', err)
      }
    }
    checkSyncStatus()
  }, [])

  const handleManualSync = async (customQuery?: string) => {
    setIsSyncing(true)
    const targetQ = typeof customQuery === 'string' ? customQuery : search.trim()
    toast.info(
      targetQ
        ? (isRtl ? `جاري فحص وتحديث أسعار (${targetQ}) من بوابة الدواء...` : `Checking and updating prices for (${targetQ}) from the drug portal...`)
        : (isRtl ? 'جاري فحص وتحديث أحدث أسعار الأدوية من بوابة الدواء...' : 'Checking and updating the latest drug prices from the drug portal...')
    )
    try {
      let totalAdded = 0
      let totalUpdated = 0
      let totalUnchanged = 0
      let lastData: any = null
      const maxBatches = targetQ ? 1 : 20

      for (let batch = 0; batch < maxBatches; batch++) {
        const res = await fetch('/api/sync-daily-prices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: targetQ || undefined, pages: 6, force: !targetQ && batch === 0 })
        })
        const data = await res.json()
        lastData = data
        if (!res.ok || !data.success) {
          toast.error(serverMessage(data.message, isRtl) || serverMessage(data.error, isRtl) || (isRtl ? 'تعذر إكمال التحديث حالياً.' : 'Could not complete the update right now.'))
          return
        }

        totalAdded += Number(data.addedCount) || 0
        totalUpdated += Number(data.priceChangedCount ?? data.updatedCount) || 0
        totalUnchanged += Number(data.verifiedCount ?? data.unchangedCount) || 0
        setSyncStats({ added: totalAdded, updated: totalUpdated, unchanged: totalUnchanged })

        if (data.status === 'COMPLETED' || data.status === 'ALREADY_RUNNING') {
          if (!targetQ && data.status === 'COMPLETED') setLastSyncDate(data.cairoDate)
          await refreshDrugs()
          toast.success(
            targetQ
              ? (serverMessage(data.message, isRtl) || (isRtl ? 'تم تحديث الدواء بنجاح!' : 'Drug updated successfully!'))
              : (isRtl
                ? `تمت مزامنة أحدث الأدوية بنجاح (${totalAdded} جديد، ${totalUpdated} تحديث سعر).`
                : `Latest drugs synced successfully (${totalAdded} new, ${totalUpdated} price updates).`)
          )
          return
        }

        if (data.status !== 'PARTIAL') break
      }

      await refreshDrugs()
      if (lastData?.status === 'PARTIAL') {
        toast.info(serverMessage(lastData.message, isRtl) || (isRtl ? 'التحديث جارٍ ويُستكمل تلقائيًا' : 'Update in progress and will finish automatically'))
      }
    } catch (e: any) {
      toast.error((isRtl ? 'حدث خطأ أثناء فحص وتحديث الأسعار: ' : 'Error while checking and updating prices: ') + (e.message || ''))
    } finally {
      setIsSyncing(false)
      setSyncingDrugName(null)
    }
  }

  // Merge the API db with the custom clinic drugs, strictly eliminating duplicates
  const allDrugs = useMemo(() => {
    const drugMap = new Map<string, DrugItem>()

    // 1. Custom clinic drugs take highest priority
    for (const d of customDrugs) {
      const key = (d.slug ? d.slug : '') || (d.id ? String(d.id) : normalizeDrugKey(d.name))
      drugMap.set(key, d)
    }

    // 2. Add API drugs from authoritative market catalog without collapsing distinct dosages or pack counts
    for (let idx = 0; idx < apiDrugs.length; idx++) {
      const api = apiDrugs[idx]
      const name = api.name || api.commercial_name_en || api.commercial_name_ar
      const key = (api.slug ? api.slug : '') || (api.id ? String(api.id) : normalizeDrugKey(name)) || `api-${idx}`
      if (!drugMap.has(key)) {
        drugMap.set(key, {
          id: api.id || `api-${idx}`,
          slug: api.slug,
          name: name,
          nameAr: api.nameAr || api.commercial_name_ar || '',
          commercial_name_en: api.commercial_name_en || name,
          commercial_name_ar: api.commercial_name_ar || api.nameAr || '',
          activeIngredient: api.activeIngredient || api.scientific_name || 'غير متوفر',
          company: api.company || api.manufacturer || 'غير محددة',
          form: (api.form || api.route || 'غير محدد') as any,
          price: api.price || api.price_egp || 0,
          isFavorite: false,
          isMarketUpdated: api.isMarketUpdated,
          lastMarketUpdate: api.lastMarketUpdate,
          oldPrice: api.oldPrice
        })
      }
    }

    return Array.from(drugMap.values())
  }, [apiDrugs, customDrugs])

  const toggleFavorite = async (drugName: string) => {
    if (!clinicId) return
    const isFav = favoriteList.includes(drugName)
    const newList = isFav
      ? favoriteList.filter(d => d !== drugName)
      : [...favoriteList, drugName]
    
    setFavoriteList(newList)
    try {
      // Direct Firestore SDK update with server fallback
      const response = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorite_drugs: newList, favoriteDrugs: newList })
      })
      if (!response.ok) throw new Error(isRtl ? 'تعذر تحديث قائمة المفضلة' : 'Could not update favorites')
      toast.success(isFav ? (isRtl ? 'تم الإزالة من المفضلة' : 'Removed from favorites') : (isRtl ? 'تمت الإضافة للمفضلة' : 'Added to favorites'))
    } catch (err) {
      toast.error(isRtl ? 'حدث خطأ أثناء حفظ المفضلة' : 'Error saving favorites')
      setFavoriteList(favoriteList) // Revert
    }
  }

  // Persistent manual drug addition directly saved to Firestore
  const handleAddDrug = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newDrug.name || !newDrug.price) {
      toast.error(isRtl ? 'برجاء إدخال اسم الدواء والسعر' : 'Please enter the medicine name and price')
      return
    }

    setIsSubmittingDrug(true)
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())

    const drug: DrugItem = {
      id: `custom-${Date.now()}`,
      name: newDrug.name.trim(),
      activeIngredient: newDrug.activeIngredient?.trim() || 'غير متوفر',
      company: newDrug.company?.trim() || 'مخصصة للعيادة',
      form: (newDrug.form as any) || 'أقراص',
      price: Number(newDrug.price),
      isFavorite: false,
      isMarketUpdated: false,
      lastMarketUpdate: todayStr
    }

    const updated = [drug, ...customDrugs]
    setCustomDrugs(updated)

    if (clinicId) {
      try {
        const response = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ custom_drugs: updated })
        })
        if (!response.ok) throw new Error(isRtl ? 'تعذر حفظ الدواء في قاعدة البيانات' : 'Could not save the medicine to the database')
        toast.success(isRtl ? 'تم حفظ الدواء بنجاح في قاعدة بيانات العيادة الدائمة' : 'Medicine saved to the clinic\'s permanent database')
      } catch (err) {
        console.error('Error saving custom drug:', err)
        toast.error(isRtl ? 'تم حفظ الدواء محلياً ولكن تعذر مزامنة السحابة' : 'Medicine saved locally, but cloud sync failed')
      }
    } else {
      toast.success(isRtl ? 'تمت إضافة الدواء بنجاح' : 'Medicine added')
    }

    setIsSubmittingDrug(false)
    setIsAddOpen(false)
    setNewDrug({ name: '', activeIngredient: '', company: '', form: 'أقراص', price: 0 })
  }

  const companies = useMemo(() => {
    return Array.from(new Set(allDrugs.map(d => d.company))).filter(Boolean)
  }, [allDrugs])

  const forms = useMemo(() => {
    return Array.from(new Set(allDrugs.map(d => d.form))).filter(Boolean)
  }, [allDrugs])

  const filtered = useMemo(() => {
    return allDrugs.filter(d => {
      const matchSearch = matchesDrugSearch(d, search)
      const matchCompany = companyFilter === 'ALL' || d.company === companyFilter
      const matchForm = formFilter === 'ALL' || d.form === formFilter
      const matchFav = !showOnlyFavorites || favoriteList.includes(d.name)
      return matchSearch && matchCompany && matchForm && matchFav
    })
  }, [allDrugs, search, companyFilter, formFilter, showOnlyFavorites, favoriteList])

  // Pagination slice
  const paginated = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage
    return filtered.slice(start, start + itemsPerPage)
  }, [filtered, currentPage])

  const totalPages = Math.ceil(filtered.length / itemsPerPage) || 1

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#087CF4] to-[#02CFF3] text-white flex items-center justify-center shadow-md shadow-primary/20 shrink-0">
              <Pill className="w-5 h-5" />
            </div>
            <span>{t('drug_directory', 'دليل الأدوية المركزي')}</span>
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <p className="text-xs text-muted-foreground">
              {t('drugs_db_subtitle', 'قاعدة بيانات الأدوية المصرية المصنفة بالمواد الفعالة والأسعار المعتمدة')}
            </p>
            <span className="text-[0.6875rem] font-bold text-primary bg-primary/10 border border-primary/20 px-2.5 py-0.5 rounded-full flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-cyan-500" />
              {lastSyncDate ? `${t('last_updated_on', 'تم التحديث بتاريخ')}: ${lastSyncDate}` : (isRtl ? 'لم يتم التحقق من آخر تحديث بعد' : 'Last update not checked yet')}
            </span>
            {syncStats && (
              <span className="text-[0.6875rem] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                {isRtl ? `+${syncStats.added} جديد | ${syncStats.updated} محدث | ${syncStats.unchanged} مطابق` : `+${syncStats.added} new | ${syncStats.updated} updated | ${syncStats.unchanged} unchanged`}
              </span>
            )}
          </div>
        </div>

        {/* Header Actions */}
        <div data-tour="drugs-actions" className="flex flex-wrap items-center gap-2">
          {/* Manual Sync Button */}
          <Button
            onClick={() => handleManualSync()}
            disabled={isSyncing}
            variant="outline"
            className="h-10 px-3.5 text-xs font-bold border-border text-foreground bg-card hover:bg-secondary rounded-xl cursor-pointer shadow-xs"
            title={t('manual_sync_tooltip', 'فحص ومزامنة أحدث أسعار الأدوية المعتمدة')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'} ${isSyncing && !syncingDrugName ? 'animate-spin' : ''}`} />
            {isSyncing && !syncingDrugName ? t('syncing', 'جاري التحديث...') : t('manual_sync', 'تحديث يدوي للأسعار')}
          </Button>

          {/* Search-targeted instant price sync */}
          {search.trim().length >= 2 && (
            <Button
              type="button"
              onClick={() => handleManualSync(search.trim())}
              disabled={isSyncing}
              className="h-10 px-3.5 text-xs font-black yalla-gradient-btn rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5 text-white"
              title={isRtl ? `جلب أحدث تسعيرة لـ "${search.trim()}" ومطابقتها` : `Fetch and match the latest price for "${search.trim()}"`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {t('sync_target_instant', 'تحديث')} &quot;{search.trim()}&quot; {t('instant', 'فورياً')}
            </Button>
          )}

          {/* Add Custom Drug Dialog */}
          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger className="yalla-gradient-btn font-bold h-10 px-4 rounded-xl text-xs shadow-md inline-flex items-center justify-center cursor-pointer text-white">
              <Plus className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
              {t('add_new_drug', 'إضافة دواء جديد')}
            </DialogTrigger>
            <DialogContent className="max-w-md bg-card border border-border shadow-2xl rounded-3xl text-card-foreground" dir={dir}>
              <DialogHeader>
                <DialogTitle className="text-lg font-black text-foreground flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <Pill className="w-4 h-4" />
                  </div>
                  {t('add_custom_clinic_drug', 'إضافة دواء دائم للعيادة')}
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleAddDrug} className="space-y-4 py-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">{t('drug_trade_name', 'الاسم التجاري للدواء *')}</Label>
                  <Input
                    required
                    value={newDrug.name}
                    onChange={e => setNewDrug({...newDrug, name: e.target.value})}
                    placeholder="Congestal 500mg"
                    className="h-10 text-sm bg-background border border-input rounded-xl text-foreground"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">{t('active_ingredient', 'المادة الفعالة')}</Label>
                  <Input
                    value={newDrug.activeIngredient}
                    onChange={e => setNewDrug({...newDrug, activeIngredient: e.target.value})}
                    placeholder="Paracetamol / Pseudoephedrine"
                    className="h-10 text-sm bg-background border border-input rounded-xl text-foreground"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-foreground">{t('manufacturer', 'الشركة المصنعة')}</Label>
                    <Input
                      value={newDrug.company}
                      onChange={e => setNewDrug({...newDrug, company: e.target.value})}
                      placeholder="Sigma"
                      className="h-10 text-sm bg-background border border-input rounded-xl text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-foreground">{t('dosage_form', 'الشكل الدوائي')}</Label>
                    <select
                      value={newDrug.form}
                      onChange={e => setNewDrug({...newDrug, form: e.target.value as any})}
                      className="w-full h-10 px-3 rounded-xl border border-input text-sm bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="أقراص">{language === 'en' ? 'Tablets' : 'أقراص'}</option>
                      <option value="كبسولات">{language === 'en' ? 'Capsules' : 'كبسولات'}</option>
                      <option value="شراب">{language === 'en' ? 'Syrup' : 'شراب'}</option>
                      <option value="حقن">{language === 'en' ? 'Injections' : 'حقن'}</option>
                      <option value="مرهم / دهان">{language === 'en' ? 'Ointment / Cream' : 'مرهم / دهان'}</option>
                      <option value="نقط">{language === 'en' ? 'Drops' : 'نقط'}</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">{t('price_egp_label', 'السعر (جنيه مصري) *')}</Label>
                  <Input
                    required
                    type="number"
                    min="0"
                    step="0.5"
                    value={newDrug.price || ''}
                    onChange={e => setNewDrug({...newDrug, price: Number(e.target.value)})}
                    placeholder="0.00"
                    className="h-10 text-sm bg-background border border-input rounded-xl text-foreground"
                  />
                </div>

                <div className="pt-3 flex gap-2">
                  <Button
                    type="submit"
                    disabled={isSubmittingDrug}
                    className="flex-1 yalla-gradient-btn font-bold h-10 rounded-xl text-xs cursor-pointer text-white"
                  >
                    {isSubmittingDrug ? t('saving', 'جاري الحفظ...') : t('save_to_clinic_db', 'حفظ في قاعدة بيانات العيادة')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsAddOpen(false)}
                    className="h-10 text-xs font-bold rounded-xl border-border text-foreground hover:bg-secondary"
                  >
                    {t('cancel', 'إلغاء')}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* 2. National Drug Directory & Market Overview Statistics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="yalla-card p-3.5 bg-card border border-border flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-2xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
            <Pill className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[0.6875rem] text-muted-foreground font-semibold">{t('loaded_drugs', 'دليل الأدوية الفوري')}</div>
            <div className="text-base font-black text-foreground"><AnimatedNumber value={allDrugs.length} /> {t('medication', 'دواء')}</div>
          </div>
        </div>

        <div className="yalla-card p-3.5 bg-card border border-border flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-2xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[0.6875rem] text-muted-foreground font-semibold">{t('national_drugs_coverage', 'سجل الأدوية المعتمدة')}</div>
            <div className="text-base font-black text-foreground"><AnimatedNumber value={27600} suffix="+" /> {t('medication', 'دواء')}</div>
          </div>
        </div>

        <div className="yalla-card p-3.5 bg-card border border-border flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[0.6875rem] text-muted-foreground font-semibold">{t('price_tracking', 'تسعيرة الدواء')}</div>
            <div className="text-base font-black text-emerald-600 dark:text-emerald-400">{t('daily_market_update', 'محدث يومياً')}</div>
          </div>
        </div>

        <div className="yalla-card p-3.5 bg-card border border-border flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-2xl bg-violet-500/10 text-violet-500 flex items-center justify-center shrink-0">
            <FileSignature className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[0.6875rem] text-muted-foreground font-semibold">{t('bilingual_search', 'لغات البحث')}</div>
            <div className="text-base font-black text-foreground">{isRtl ? 'عربي / English' : 'Arabic / English'}</div>
          </div>
        </div>
      </div>

      {/* 2. Search & Multi-Filters Bar */}
      <div data-tour="drugs-search" className="yalla-card p-4 space-y-3 bg-card border border-border">
        <div className="grid sm:grid-cols-12 gap-3 items-center">
          {/* Universal Search Input */}
          <div className="sm:col-span-5 relative">
            <Search className={`w-4 h-4 absolute ${isRtl ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2 text-muted-foreground`} />
            <Input
              value={search}
              onChange={e => { setSearch(e.target.value); setCurrentPage(1); }}
              placeholder={isRtl ? "ابحث باسم الدواء أو المادة الفعالة أو الشركة..." : "Search by drug, active ingredient, or company..."}
              className={`${isRtl ? 'pr-10' : 'pl-10'} h-10 text-sm bg-background border border-input rounded-xl text-foreground focus:ring-2 focus:ring-primary`}
            />
          </div>

          {/* Company Filter */}
          <div className="sm:col-span-3">
            <select
              value={companyFilter}
              onChange={e => { setCompanyFilter(e.target.value); setCurrentPage(1); }}
              className="w-full h-10 px-3 rounded-xl border border-input text-xs font-bold text-foreground bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
            >
              <option value="ALL">{t('all_companies', 'كل الشركات')}</option>
              {companies.map(c => (
                <option key={c} value={c}>{drugCompanyLabel(c, isRtl)}</option>
              ))}
            </select>
          </div>

          {/* Form Filter */}
          <div className="sm:col-span-2">
            <select
              value={formFilter}
              onChange={e => { setFormFilter(e.target.value); setCurrentPage(1); }}
              className="w-full h-10 px-3 rounded-xl border border-input text-xs font-bold text-foreground bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
            >
              <option value="ALL">{t('all_forms', 'كل الأشكال')}</option>
              {forms.map(f => (
                <option key={f} value={f}>{drugFormLabel(f, isRtl)}</option>
              ))}
            </select>
          </div>

          {/* Favorites Filter Button */}
          <div className="sm:col-span-2">
            <Button
              type="button"
              variant={showOnlyFavorites ? "default" : "outline"}
              onClick={() => { setShowOnlyFavorites(!showOnlyFavorites); setCurrentPage(1); }}
              className={`w-full h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                showOnlyFavorites
                  ? 'bg-amber-500 hover:bg-amber-600 text-white border-transparent'
                  : 'border-border text-foreground hover:bg-secondary'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${showOnlyFavorites ? 'fill-white text-white' : 'text-amber-500'}`} />
              <span>{t('favorites', 'المفضلة')} ({favoriteList.length})</span>
            </Button>
          </div>
        </div>
      </div>

      {/* 3. Drug Directory Desktop Table */}
      <div data-tour="drugs-table" className="yalla-card overflow-hidden relative min-h-[400px] hidden md:block border border-border">
        {isApiLoading ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background/80 backdrop-blur-xs">
            <Loader2 className="w-8 h-8 text-primary animate-spin" />
            <p className="mt-4 text-sm font-bold text-muted-foreground">{language === 'en' ? 'Loading drug directory and price database...' : 'جاري تحميل بيانات الأدوية والأسعار...'}</p>
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-sm`}>
            <thead className="bg-secondary/60 border-b border-border text-muted-foreground text-xs font-bold select-none">
              <tr>
                <th className="py-3.5 px-3 text-center w-12">{t('favorites', 'المفضلة')}</th>
                <th className="py-3.5 px-4">{t('drug_name', 'اسم الدواء')}</th>
                <th className="py-3.5 px-4">{t('active_ingredient', 'المادة الفعالة')}</th>
                <th className="py-3.5 px-4">{t('manufacturer', 'الشركة')}</th>
                <th className="py-3.5 px-4">{t('dosage_form', 'الشكل')}</th>
                <th className="py-3.5 px-4 text-center">{t('price', 'السعر')}</th>
                <th className="py-3.5 px-4 text-center">{t('actions', 'الإجراءات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {paginated.length === 0 && !isApiLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    <p className="text-sm font-bold">
                      {t('no_data', 'لا توجد أدوية مطابقة للبحث محلياً.')}
                    </p>
                    {search.trim().length >= 2 && (
                      <div className="pt-3">
                        <Button
                          onClick={() => handleManualSync(search.trim())}
                          disabled={isSyncing}
                          className="text-xs font-bold gap-2 yalla-gradient-btn text-white rounded-xl shadow-md cursor-pointer"
                        >
                          {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                          <span>{isRtl ? `بحث مباشر وتحديث فوري لـ "${search.trim()}" من دليل الأدوية (27,600+ دواء)` : `Live search and instant update for "${search.trim()}" from the drug directory (27,600+ medicines)`}</span>
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                paginated.map((drug) => {
                  const isFav = favoriteList.includes(drug.name)
                  return (
                    <tr key={drug.id} className="hover:bg-secondary/40 transition-colors">
                      {/* Favorite Toggle Star */}
                      <td className="py-3.5 px-3 text-center">
                        <button
                          onClick={() => toggleFavorite(drug.name)}
                          className="p-1 rounded-lg hover:bg-amber-500/10 text-muted-foreground/40 hover:text-amber-500 transition-colors cursor-pointer"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              isFav ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'
                            }`}
                          />
                        </button>
                      </td>

                      {/* Drug Name with click to inspect */}
                      <td className="py-3.5 px-4">
                        <button
                          onClick={() => setSelectedDrug(drug)}
                          className="text-start font-bold text-xs text-foreground hover:text-primary transition-colors cursor-pointer flex flex-col items-start gap-0.5"
                        >
                          <span className="font-extrabold text-sm text-foreground hover:text-primary">
                            {isRtl ? (drug.nameAr || drug.commercial_name_ar || drug.name) : (drug.commercial_name_en || drug.name)}
                          </span>
                          {(drug.nameAr || drug.commercial_name_ar) && (
                            <span className="text-[0.6875rem] text-muted-foreground font-mono">
                              {isRtl ? (drug.commercial_name_en || drug.name) : (drug.nameAr || drug.commercial_name_ar)}
                            </span>
                          )}
                        </button>
                      </td>

                      {/* Active Ingredient */}
                      <td className="py-3.5 px-4 text-xs text-muted-foreground font-mono">
                        {drug.activeIngredient}
                      </td>

                      {/* Company */}
                      <td className="py-3.5 px-4 text-xs font-semibold text-muted-foreground">
                        {drugCompanyLabel(drug.company, isRtl)}
                      </td>

                      {/* Form */}
                      <td className="py-3.5 px-4">
                        <span className="inline-block text-[0.6875rem] font-semibold px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                          {drugFormLabel(drug.form, isRtl) || tDynamic(drug.form)}
                        </span>
                      </td>

                      {/* Price */}
                      <td className="py-3.5 px-4 text-center font-bold text-xs">
                        <div className="flex flex-col items-center justify-center">
                          <div className="flex items-center gap-1.5 justify-center">
                            {drug.price && Number(drug.price) > 0 ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-black text-sm">
                                {drug.price} {t('currency_egp', 'ج.م')}
                              </span>
                            ) : (
                              <span className="text-muted-foreground text-[0.6875rem]">
                                {t('price_not_available', 'السعر غير متوفر')}
                              </span>
                            )}
                            {drug.oldPrice && Number(drug.oldPrice) !== Number(drug.price) && (
                              <span className="line-through text-muted-foreground/60 text-[0.625rem]" title={language === 'en' ? 'Previous Price' : 'السعر السابق'}>
                                {drug.oldPrice} {t('currency_egp', 'ج.م')}
                              </span>
                            )}
                          </div>
                          {drug.lastMarketUpdate && (
                            <span className="text-[0.5625rem] font-medium text-muted-foreground mt-0.5">
                              {drug.lastMarketUpdate}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <Link href={`/clinic/${slug}/admin/prescriptions?drug=${encodeURIComponent(drug.name)}`}>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2.5 text-[0.6875rem] font-bold text-primary border-border hover:bg-primary/10 rounded-xl cursor-pointer gap-1.5"
                            >
                              <FileSignature className="w-3.5 h-3.5" />
                              {t('add_to_prescription', 'إضافة للروشتة')}
                            </Button>
                          </Link>

                          <button
                            type="button"
                            onClick={() => {
                              setSyncingDrugName(drug.name)
                              handleManualSync(drug.slug || drug.id || drug.name)
                            }}
                            disabled={isSyncing}
                            className="p-1.5 rounded-lg border border-border hover:border-amber-400 hover:bg-amber-500/10 text-muted-foreground hover:text-amber-500 transition-colors cursor-pointer"
                            title={language === 'en' ? 'Sync this drug price instantly' : 'تحديث سعر هذا الدواء فورياً'}
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${syncingDrugName === drug.name && isSyncing ? 'animate-spin text-amber-500' : ''}`} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Desktop Table Pagination Footer */}
        <div className="p-4 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground bg-secondary/30">
          <div>
            {t('showing_count', 'عرض')} {paginated.length} {t('out_of', 'من أصل')} {filtered.length} {t('drugs_unit', 'دواء')}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className="h-8 px-3 text-xs font-bold rounded-xl border-border"
            >
              {t('previous', 'السابق')}
            </Button>

            <div className="flex items-center px-4 font-semibold text-foreground bg-card border border-border rounded-xl h-8">
              {t('page', 'صفحة')} {currentPage} {t('of_pages', 'من')} {totalPages}
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="h-8 px-3 text-xs font-bold rounded-xl border-border"
            >
              {t('next', 'التالي')}
            </Button>
          </div>
        </div>
      </div>

      {/* 4. Drug Directory Mobile Cards View */}
      <div className="block md:hidden space-y-3">
        {isApiLoading ? (
          <div className="p-8 text-center bg-card rounded-2xl border border-border">
            <Loader2 className="w-7 h-7 text-primary animate-spin mx-auto" />
            <p className="mt-2 text-xs font-bold text-muted-foreground">{language === 'en' ? 'Loading drug directory...' : 'جاري تحميل بيانات الأدوية...'}</p>
          </div>
        ) : paginated.length === 0 ? (
          <div className="p-8 text-center bg-card rounded-2xl border border-border text-muted-foreground text-xs space-y-3">
            <p className="font-bold">{t('no_data', 'لا توجد أدوية مطابقة للبحث محلياً.')}</p>
            {search.trim().length >= 2 && (
              <Button
                onClick={() => handleManualSync(search.trim())}
                disabled={isSyncing}
                className="text-xs font-bold gap-2 yalla-gradient-btn text-white rounded-xl shadow-md cursor-pointer mx-auto"
              >
                {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{isRtl ? 'بحث في دليل الأدوية الشامل (27,600+ دواء)' : 'Search the full drug directory (27,600+ medicines)'}</span>
              </Button>
            )}
          </div>
        ) : (
          paginated.map((drug) => {
            const isFav = favoriteList.includes(drug.name)
            return (
              <div
                key={drug.id}
                className="yalla-card p-4 space-y-2.5 border border-border"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <h3 className="font-extrabold text-sm text-foreground leading-snug">
                      {isRtl ? (drug.nameAr || drug.commercial_name_ar || drug.name) : (drug.commercial_name_en || drug.name)}
                    </h3>
                    {(drug.nameAr || drug.commercial_name_ar) && (
                      <p className="text-[0.6875rem] text-muted-foreground font-mono mt-0.5">
                        {isRtl ? (drug.commercial_name_en || drug.name) : (drug.nameAr || drug.commercial_name_ar)}
                      </p>
                    )}
                    <p className="text-[0.6875rem] text-primary/80 font-mono mt-0.5">
                      {isRtl ? 'المادة:' : 'Ingredient:'} {drug.activeIngredient}
                    </p>
                  </div>
                  <button
                    onClick={() => toggleFavorite(drug.name)}
                    className="p-1 text-muted-foreground/40 hover:text-amber-500 cursor-pointer"
                  >
                    <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'}`} />
                  </button>
                </div>

                <div className="flex items-center justify-between text-xs pt-1 border-t border-border">
                  <span className="text-muted-foreground text-[0.6875rem]">{drugCompanyLabel(drug.company, isRtl)} • {drugFormLabel(drug.form, isRtl) || tDynamic(drug.form)}</span>
                  <div>
                    {drug.price && Number(drug.price) > 0 ? (
                      <span className="font-black text-emerald-600 dark:text-emerald-400">
                        {drug.price} {t('currency_egp', 'ج.م')}
                      </span>
                    ) : (
                      <span className="text-[0.625rem] text-muted-foreground">{t('price_not_available', 'السعر غير متوفر')}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Link
                    href={`/clinic/${slug}/admin/prescriptions?drug=${encodeURIComponent(drug.name)}`}
                    className="flex-1"
                  >
                    <Button
                      size="sm"
                      className="w-full h-8 text-[0.6875rem] font-bold yalla-gradient-btn rounded-xl gap-1.5"
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      {t('add_to_prescription', 'إضافة للروشتة')}
                    </Button>
                  </Link>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedDrug(drug)}
                    className="h-8 px-2.5 text-[0.6875rem] rounded-xl border-border"
                  >
                    <Info className="w-3.5 h-3.5 text-primary" />
                  </Button>
                </div>
              </div>
            )
          })
        )}

        {/* Mobile Pagination */}
        <div className="flex items-center justify-between p-3 rounded-2xl bg-card border border-border text-xs">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
            disabled={currentPage === 1}
            className="h-8 px-3 rounded-xl border-border"
          >
            {t('previous', 'السابق')}
          </Button>
          <span className="font-bold text-foreground">
            {currentPage} / {totalPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
            disabled={currentPage === totalPages}
            className="h-8 px-3 rounded-xl border-border"
          >
            {t('next', 'التالي')}
          </Button>
        </div>
      </div>

      {/* 5. Drug Details Modal */}
      {selectedDrug && (
        <Dialog open={!!selectedDrug} onOpenChange={() => setSelectedDrug(null)}>
          <DialogContent className="max-w-md bg-card border border-border shadow-2xl rounded-3xl" dir={dir}>
            <DialogHeader>
              <DialogTitle className="text-lg font-black text-foreground flex items-center justify-between">
                <span>{selectedDrug.name}</span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-3 py-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-secondary/50 border border-border space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('active_ingredient', 'المادة الفعالة')}:</span>
                  <span className="font-bold text-foreground font-mono">{selectedDrug.activeIngredient}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('manufacturer', 'الشركة المصنعة')}:</span>
                  <span className="font-bold text-foreground">{drugCompanyLabel(selectedDrug.company, isRtl)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('dosage_form', 'الشكل الدوائي')}:</span>
                  <span className="font-bold text-primary">{tDynamic(selectedDrug.form)}</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-border">
                  <span className="text-muted-foreground">{t('current_price', 'السعر المعتمد')}:</span>
                  <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                    {selectedDrug.price && Number(selectedDrug.price) > 0
                      ? `${selectedDrug.price} ${t('currency_egp', 'ج.م')}`
                      : t('price_not_available', 'السعر غير متوفر حالياً')}
                  </span>
                </div>
                {selectedDrug.lastMarketUpdate && (
                  <div className="flex justify-between text-[0.6875rem] text-muted-foreground pt-1">
                    <span>{t('last_updated_on', 'تاريخ آخر تحديث')}:</span>
                    <span>{selectedDrug.lastMarketUpdate}</span>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <Link
                  href={`/clinic/${slug}/admin/prescriptions?drug=${encodeURIComponent(selectedDrug.name)}`}
                  className="flex-1"
                >
                  <Button className="w-full yalla-gradient-btn font-bold h-10 rounded-xl text-xs gap-1.5">
                    <FileSignature className="w-4 h-4" />
                    {t('add_to_prescription', 'استخدام في روشتة')}
                  </Button>
                </Link>
                <Button
                  variant="outline"
                  onClick={() => setSelectedDrug(null)}
                  className="h-10 px-4 text-xs font-bold rounded-xl border-border"
                >
                  {t('close', 'إغلاق')}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

    </div>
  )
}
