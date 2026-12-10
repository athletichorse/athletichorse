/** Plain names for the activity log, in both languages. A test checks every audit("…") call has one. */
export const ACTIVITY_LABELS: Record<string, { en: string; ar: string }> = {
  "advance.add": { en: "Advance added", ar: "إضافة سلفة" },
  "advance.update": { en: "Advance changed", ar: "تعديل سلفة" },
  "attendance.day": { en: "Daily attendance saved", ar: "حفظ حضور اليوم" },
  "attendance.save": { en: "Attendance saved", ar: "حفظ الحضور" },
  "b2b.payment": { en: "B2B order payment", ar: "دفعة طلب شركات" },
  "backup.download": { en: "Backup downloaded", ar: "تنزيل نسخة احتياطية" },
  "breaks.settings": { en: "Break settings changed", ar: "تعديل إعدادات الاستراحات" },
  "cash_sheet.change": { en: "Cash sheet day changed", ar: "تعديل يوم في كشف النقدية" },
  "cash_sheet.save": { en: "Cash sheet day typed", ar: "إدخال يوم في كشف النقدية" },
  "cash_sheet.set_pin": { en: "Cash sheet PIN set", ar: "تعيين رمز كشف النقدية" },
  "collection.create": { en: "Courier collection added", ar: "إضافة تحصيل شركة شحن" },
  "company.update": { en: "Company details changed", ar: "تعديل بيانات الشركة" },
  "customer.create": { en: "Customer added", ar: "إضافة عميل" },
  "customer.update": { en: "Customer changed", ar: "تعديل عميل" },
  "employee.update": { en: "Employee details changed", ar: "تعديل بيانات موظف" },
  "evaluation.save": { en: "Staff evaluation saved", ar: "حفظ تقييم الموظفين" },
  "expense.one_off": { en: "One-off expense", ar: "مصروف لمرة واحدة" },
  "expense.paid": { en: "Expense paid", ar: "دفع مصروف" },
  "expense.recurring_create": { en: "Recurring expense added", ar: "إضافة مصروف متكرر" },
  "expense.recurring_update": { en: "Recurring expense changed", ar: "تعديل مصروف متكرر" },
  "expense_type.create": { en: "Expense type added", ar: "إضافة نوع مصروف" },
  "expense_type.update": { en: "Expense type changed", ar: "تعديل نوع مصروف" },
  "marketing.budget": { en: "Marketing budget set", ar: "تحديد ميزانية التسويق" },
  "marketing.campaign_create": { en: "Campaign added", ar: "إضافة حملة" },
  "marketing.campaign_update": { en: "Campaign changed", ar: "تعديل حملة" },
  "marketing.meta_sync": { en: "Ads synced from Meta", ar: "مزامنة الإعلانات من ميتا" },
  "orders.sync": { en: "Website orders synced", ar: "مزامنة طلبات الموقع" },
  "permissions.role": { en: "Role permissions changed", ar: "تعديل صلاحيات مجموعة" },
  "permissions.user": { en: "A person’s permissions changed", ar: "تعديل صلاحيات شخص" },
  "pos.quotation": { en: "Quotation made", ar: "إنشاء عرض سعر" },
  "pos.quotation_cancel": { en: "Quotation cancelled", ar: "إلغاء عرض سعر" },
  "pos.quotation_edit": { en: "Quotation changed", ar: "تعديل عرض سعر" },
  "pos.return": { en: "Return at the till", ar: "مرتجع في الكاشير" },
  "pos.sale": { en: "Sale at the till", ar: "بيع في الكاشير" },
  "pos.shift_close": { en: "Drawer closed", ar: "إغلاق الدرج" },
  "pos.shift_open": { en: "Drawer opened", ar: "فتح الدرج" },
  "price_level.create": { en: "Price level added", ar: "إضافة مستوى سعر" },
  "price_level.fill": { en: "Level prices worked out by %", ar: "حساب أسعار مستوى بالنسبة" },
  "price_level.update": { en: "Price level changed", ar: "تعديل مستوى سعر" },
  "product.create": { en: "Item added", ar: "إضافة صنف" },
  "product.update": { en: "Item changed", ar: "تعديل صنف" },
  "product_group.create": { en: "Item group added", ar: "إضافة مجموعة أصناف" },
  "products.add_from_prices_file": { en: "Items added from a prices file", ar: "إضافة أصناف من ملف أسعار" },
  "products.import_file": { en: "Items file uploaded", ar: "رفع ملف أصناف" },
  "products.level_prices_file": { en: "Level prices file uploaded", ar: "رفع ملف أسعار المستويات" },
  "products.sync": { en: "Items synced from the website", ar: "مزامنة الأصناف من الموقع" },
  "purchase.approve_prices": { en: "Higher purchase prices approved", ar: "اعتماد أسعار شراء أعلى" },
  "purchase.fix_price": { en: "Received price corrected", ar: "تصحيح سعر بضاعة مستلمة" },
  "purchase.receive": { en: "Goods received", ar: "استلام بضاعة" },
  "purchase.return": { en: "Returned to supplier", ar: "مرتجع إلى المورد" },
  "purchasing.fx_rates": { en: "Exchange rates changed", ar: "تعديل أسعار الصرف" },
  "security.device_lock": { en: "Device lock changed", ar: "تعديل قفل الأجهزة" },
  "security.hours": { en: "Working hours lock changed", ar: "تعديل قفل ساعات العمل" },
  "staff.create": { en: "Staff member added", ar: "إضافة موظف" },
  "staff.update": { en: "Staff member changed", ar: "تعديل موظف" },
  "stock.condition": { en: "Item condition marked", ar: "تسجيل حالة صنف" },
  "stock.defect_settle": { en: "Defect settled", ar: "تسوية صنف معيب" },
  "stock.request": { en: "Stock request made", ar: "طلب بضاعة" },
  "stock.request_cancel": { en: "Stock request cancelled", ar: "إلغاء طلب بضاعة" },
  "stock.transfer_received": { en: "Transfer received", ar: "استلام تحويل" },
  "supplier.create": { en: "Supplier added", ar: "إضافة مورد" },
  "supplier.items_link": { en: "Items linked to a supplier", ar: "ربط أصناف بمورد" },
  "supplier.item_link": { en: "Item supplier changed", ar: "تعديل مورد صنف" },
  "purchase.reorder": { en: "Supplier reorder made", ar: "إنشاء طلب مورد" },
  "purchase.create": { en: "Purchase order made", ar: "إنشاء أمر شراء" },
  "purchase.update": { en: "Purchase order changed", ar: "تعديل أمر شراء" },
  "supplier.payment": { en: "Supplier paid", ar: "دفع لمورد" },
  "supplier.update": { en: "Supplier changed", ar: "تعديل مورد" },
  "website.price_hold": { en: "Website price hold added", ar: "تثبيت سعر على الموقع" },
  "website.price_hold_end": { en: "Website price hold ended", ar: "إنهاء تثبيت سعر على الموقع" },
  "website.settings": { en: "Website settings changed", ar: "تعديل إعدادات الموقع" },
};

export function activityLabel(action: string, locale: string): string {
  const l = ACTIVITY_LABELS[action];
  return l ? (locale === "ar" ? l.ar : l.en) : action;
}

/** Details as short "name: value" pairs instead of raw JSON. */
export function activityDetails(d: Record<string, unknown> | null): string {
  if (!d) return "";
  return Object.entries(d)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}
