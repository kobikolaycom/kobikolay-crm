import type { ReactNode } from "react";
import { businessCardFields, type BusinessCardData, type BusinessFieldKey, type BusinessFormType } from "@/lib/business-forms";
import { instagramProfile, publicHttpUrl } from "@/lib/discovery-data";
import { cn } from "@/lib/utils";

function FieldValue({ field, value }: { field: BusinessFieldKey; value: string }) {
  if (!value) return <span className="text-slate-400">—</span>;
  const phone = field === "phone" ? value.replace(/[^\d+]/g, "") : "";
  const href = field === "website" ? publicHttpUrl(value)
    : field === "instagramUrl" ? instagramProfile(value).url
    : field === "email" ? "mailto:" + value
    : phone ? "tel:" + phone : "";
  if (!href) return value;
  return <a href={href} className="text-blue-700 hover:underline break-all" {...(field === "website" || field === "instagramUrl" ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{value}</a>;
}

/** The selected category's form controls labels, field order and visibility.
 * An existing shared record may contain values from a different category. */
export function BusinessCardFields({ formType, business, stacked = false, renderAuthorizedPerson }: {
  formType: BusinessFormType;
  business: BusinessCardData;
  stacked?: boolean;
  renderAuthorizedPerson?: (value: string) => ReactNode;
}) {
  function fields(index: number) {
    return <dl data-testid={index === 0 ? "business-card-fields" : "business-card-extra-contact"} className={cn("grid gap-x-3 gap-y-3 text-sm", stacked ? "grid-cols-1" : "grid-cols-2")}>
      {businessCardFields(formType, business, index).map(field => <div key={field.key} data-business-field={field.key} className={cn("min-w-0", field.fullWidth && !stacked && "col-span-2", stacked && "rounded-xl bg-slate-50 px-3 py-2.5")}>
        <dt className="text-xs font-medium text-slate-500">{field.label}</dt>
        <dd className="mt-1 break-words text-slate-800 [overflow-wrap:anywhere]">
          {field.key === "authorizedPerson" && renderAuthorizedPerson ? renderAuthorizedPerson(field.value) : <FieldValue field={field.key} value={field.value}/>}
        </dd>
      </div>)}
    </dl>;
  }
  return <div className="min-w-0 space-y-3">
    {fields(0)}
    {business.contacts.slice(1).map((_, offset) => {
      const index = offset + 1;
      if (!businessCardFields(formType, business, index).some(field => field.value)) return null;
      return <div key={index} className="space-y-2 border-t pt-3">
        <p className="text-xs font-medium text-slate-500">İletişim {index + 1}</p>
        {fields(index)}
      </div>;
    })}
  </div>;
}
