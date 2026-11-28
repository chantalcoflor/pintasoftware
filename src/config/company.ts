/**
 * CPPMI company facts. Copied from coverallwebsite/src/config/site.ts (branch
 * fix/major-fixes) via docs/pinta/PRODUCT.md. Edit both together; never invent facts.
 * Used in headers, emails, PDF letterheads and payslips.
 */
export const company = {
  legalName: "Coverall Preventive Products and Maintenance Inc.",
  shortName: "CPPMI",
  brandName: "Coverall",
  productName: "Pinta",
  productTagline: "Pinta by COVERALL",
  foundedOn: "2002-02-14",
  employees: 100,

  address: {
    line1: "CPPMI Bldg 1, Coverall Compound",
    barangay: "Brgy. Calubcob",
    city: "Naic",
    province: "Cavite",
    /** [CONFIRM] website uses 4100; the payroll workbook uses 4110. */
    postalCode: "4100",
    country: "Philippines",
    full: "CPPMI Bldg 1, Coverall Compound, Brgy. Calubcob, Naic, Cavite, Philippines 4100",
    short: "CPPMI Bldg. 1, Brgy. Calubcob, Naic, Cavite 4100",
  },
  contact: {
    landlines: ["(02) 8664-8860", "(02) 8475-4440"],
    mobiles: ["+63 917 362 4701", "+63 916 679 4418", "+63 947 576 8450"],
    email: "coverall.incorporated@gmail.com",
    website: "https://coverall.ph", // [CONFIRM] production domain
  },
  hours: {
    display: "Monday to Saturday, 7:00 AM – 4:00 PM",
    days: [1, 2, 3, 4, 5, 6] as const,
    start: "07:00",
    end: "16:00",
  },
  government: {
    tin: "[CONFIRM]",
    sssEmployerNo: "[CONFIRM]",
    philhealthEmployerNo: "[CONFIRM]",
    pagibigEmployerNo: "[CONFIRM]",
  },
  locale: "en-PH",
  currency: "PHP",
  timeZone: "Asia/Manila",
} as const;

export type Company = typeof company;
