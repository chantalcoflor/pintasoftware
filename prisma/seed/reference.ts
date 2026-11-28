/** Reference data: departments, positions, schedule, holidays, leave types, chart of accounts. */

export const DEPARTMENTS = [
  ["ADMIN", "Admin"],
  ["ACCOUNTING", "Accounting"],
  ["ENGINEERING", "Engineering"],
  ["OPERATIONS", "Operations"],
  ["FIELD", "Field Operations"],
  ["PRODUCTION", "Production"],
  ["RND", "R&D"],
  ["WAREHOUSE", "Warehouse/Inventory"],
  ["MAINTENANCE", "Maintenance"],
  ["LOGISTICS", "Logistics"],
  ["SECURITY", "Security"],
  ["IT", "IT"],
  ["OFFICERS", "Officers"],
] as const;

/** [departmentCode, title, isManagerial] */
export const POSITIONS: Array<[string, string, boolean]> = [
  ["ADMIN", "Admin Head", true],
  ["ADMIN", "HR and Payroll Officer", false],
  ["ADMIN", "Tech'l Sales Exec", false],
  ["ADMIN", "Corp Sec", true],
  ["ACCOUNTING", "Bookkeeper", false],
  ["ENGINEERING", "Project Engineer", false],
  ["ENGINEERING", "Estimator", false],
  ["OPERATIONS", "Dept Head", true],
  ["OPERATIONS", "Tech'l Head", true],
  ["OPERATIONS", "Supervisor", true],
  ["OPERATIONS", "Leadman", false],
  ["OPERATIONS", "Applicator", false],
  ["OPERATIONS", "Paint Applicator", false],
  ["FIELD", "Applicator", false],
  ["PRODUCTION", "Supervisor", true],
  ["PRODUCTION", "Staff", false],
  ["RND", "Prod'n Head", true],
  ["WAREHOUSE", "Warehouse Staff", false],
  ["MAINTENANCE", "Supervisor", true],
  ["LOGISTICS", "Driver", false],
  ["SECURITY", "Guard", false],
  ["IT", "IT Administrator", false],
  ["OFFICERS", "President", true],
  ["OFFICERS", "Vice President", true],
  ["OFFICERS", "Treasurer", true],
];

type HolidayType = "REGULAR" | "SPECIAL_NON_WORKING" | "SPECIAL_WORKING";
/**
 * [CONFIRM] every date against the proclamations before go-live. Eid'l Fitr and
 * Eid'l Adha are proclaimed separately once the dates are known.
 */
export const HOLIDAYS: Array<[string, string, HolidayType, string]> = [
  // 2026 — Proclamation No. 1006 (s. 2025)
  ["2026-01-01", "New Year's Day", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-02-17", "Chinese New Year", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025"],
  [
    "2026-02-25",
    "EDSA People Power Revolution Anniversary",
    "SPECIAL_WORKING",
    "Proc. 1006 s.2025",
  ],
  ["2026-03-20", "Eid'l Fitr [CONFIRM]", "REGULAR", "Separate proclamation [CONFIRM]"],
  ["2026-04-02", "Maundy Thursday", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-04-03", "Good Friday", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-04-04", "Black Saturday", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025"],
  ["2026-04-09", "Araw ng Kagitingan", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-05-01", "Labor Day", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-05-27", "Eid'l Adha [CONFIRM]", "REGULAR", "Separate proclamation [CONFIRM]"],
  ["2026-06-12", "Independence Day", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-08-21", "Ninoy Aquino Day", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025"],
  ["2026-08-31", "National Heroes Day", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-11-01", "All Saints' Day", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025"],
  ["2026-11-02", "All Souls' Day", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025 [CONFIRM]"],
  ["2026-11-30", "Bonifacio Day", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-12-08", "Feast of the Immaculate Conception", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025"],
  ["2026-12-24", "Christmas Eve", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025"],
  ["2026-12-25", "Christmas Day", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-12-30", "Rizal Day", "REGULAR", "Proc. 1006 s.2025"],
  ["2026-12-31", "Last Day of the Year", "SPECIAL_NON_WORKING", "Proc. 1006 s.2025"],
  // 2027 — Proclamation No. 1427 (s. 2026) [CONFIRM all]
  ["2027-01-01", "New Year's Day", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-02-06", "Chinese New Year", "SPECIAL_NON_WORKING", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-03-10", "Eid'l Fitr [CONFIRM]", "REGULAR", "Separate proclamation [CONFIRM]"],
  ["2027-03-25", "Maundy Thursday", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-03-26", "Good Friday", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-03-27", "Black Saturday", "SPECIAL_NON_WORKING", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-04-09", "Araw ng Kagitingan", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-05-01", "Labor Day", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-05-17", "Eid'l Adha [CONFIRM]", "REGULAR", "Separate proclamation [CONFIRM]"],
  ["2027-06-12", "Independence Day", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-08-21", "Ninoy Aquino Day", "SPECIAL_NON_WORKING", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-08-30", "National Heroes Day", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-11-01", "All Saints' Day", "SPECIAL_NON_WORKING", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-11-30", "Bonifacio Day", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  [
    "2027-12-08",
    "Feast of the Immaculate Conception",
    "SPECIAL_NON_WORKING",
    "Proc. 1427 s.2026 [CONFIRM]",
  ],
  ["2027-12-24", "Christmas Eve", "SPECIAL_NON_WORKING", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-12-25", "Christmas Day", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-12-30", "Rizal Day", "REGULAR", "Proc. 1427 s.2026 [CONFIRM]"],
  ["2027-12-31", "Last Day of the Year", "SPECIAL_NON_WORKING", "Proc. 1427 s.2026 [CONFIRM]"],
];

export interface LeaveTypeSeed {
  code: string;
  name: string;
  paid: boolean;
  days: number;
  requiresRegular?: boolean;
  minServiceMonths?: number;
  attachAfter?: number;
  gender?: "MALE" | "FEMALE";
  cash?: boolean;
  calendarDays?: boolean;
  unlimited?: boolean;
  basis: string;
}

/** [CONFIRM] against CPPMI policy. SIL 15 = CPPMI's current grant (legal minimum is 5). */
export const LEAVE_TYPES: LeaveTypeSeed[] = [
  {
    code: "SIL",
    name: "Service incentive leave",
    paid: true,
    days: 15,
    minServiceMonths: 12,
    cash: true,
    basis: "Labor Code Art. 95 (5 days min.); CPPMI grants 15 [CONFIRM]",
  },
  {
    code: "BDAY",
    name: "Birthday leave",
    paid: true,
    days: 1,
    basis: "CPPMI policy: 1 day in the birth month",
  },
  {
    code: "VL",
    name: "Vacation leave",
    paid: true,
    days: 0,
    basis: "Company-granted [CONFIRM days]",
  },
  {
    code: "SL",
    name: "Sick leave",
    paid: true,
    days: 0,
    attachAfter: 2,
    basis: "Company-granted [CONFIRM days]; medical certificate after 2 days",
  },
  {
    code: "ML",
    name: "Maternity leave",
    paid: true,
    days: 105,
    gender: "FEMALE",
    calendarDays: true,
    basis: "RA 11210 (+15 solo parent; 60 for miscarriage)",
  },
  { code: "PL", name: "Paternity leave", paid: true, days: 7, gender: "MALE", basis: "RA 8187" },
  {
    code: "SPL",
    name: "Solo parent leave",
    paid: true,
    days: 7,
    minServiceMonths: 6,
    basis: "RA 11861",
  },
  { code: "VAWC", name: "VAWC leave", paid: true, days: 10, gender: "FEMALE", basis: "RA 9262" },
  {
    code: "SLW",
    name: "Special leave for women",
    paid: true,
    days: 60,
    gender: "FEMALE",
    calendarDays: true,
    basis: "RA 9710 (gynecological surgery)",
  },
  { code: "BL", name: "Bereavement leave", paid: true, days: 3, basis: "Company policy [CONFIRM]" },
  {
    code: "LWOP",
    name: "Leave without pay",
    paid: false,
    days: 0,
    unlimited: true,
    basis: "No balance tracked",
  },
];

type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
/** [code, name, type, systemKey?, isCash?] — Philippine manufacturing chart of accounts. */
export const CHART_OF_ACCOUNTS: Array<[string, string, AccountType, string?, boolean?]> = [
  ["1000", "Cash on hand", "ASSET", "CASH_ON_HAND", true],
  ["1010", "Cash in bank", "ASSET", "CASH_IN_BANK", true],
  ["1020", "PayMongo clearing", "ASSET", "PAYMONGO_CLEARING", true],
  ["1100", "Accounts receivable", "ASSET", "ACCOUNTS_RECEIVABLE"],
  ["1150", "Advances to employees", "ASSET", "EMPLOYEE_ADVANCES"],
  ["1200", "Inventory - raw materials", "ASSET", "INVENTORY_RAW"],
  ["1210", "Inventory - finished goods", "ASSET", "INVENTORY_FINISHED"],
  ["1220", "Inventory - packaging", "ASSET", "INVENTORY_PACKAGING"],
  ["1300", "Input VAT", "ASSET", "INPUT_VAT"],
  ["1500", "Property, plant and equipment", "ASSET"],
  ["2000", "Accounts payable", "LIABILITY", "ACCOUNTS_PAYABLE"],
  ["2100", "Output VAT", "LIABILITY", "OUTPUT_VAT"],
  ["2200", "SSS payable", "LIABILITY", "SSS_PAYABLE"],
  ["2210", "PhilHealth payable", "LIABILITY", "PHILHEALTH_PAYABLE"],
  ["2220", "Pag-IBIG payable", "LIABILITY", "PAGIBIG_PAYABLE"],
  ["2230", "Withholding tax payable", "LIABILITY", "WTAX_PAYABLE"],
  ["2240", "SSS loans payable", "LIABILITY", "SSS_LOAN_PAYABLE"],
  ["2250", "Pag-IBIG loans payable", "LIABILITY", "PAGIBIG_LOAN_PAYABLE"],
  ["2300", "Salaries payable", "LIABILITY", "SALARIES_PAYABLE"],
  ["2400", "Customer deposits", "LIABILITY", "CUSTOMER_DEPOSITS"],
  ["3000", "Share capital", "EQUITY"],
  ["3100", "Retained earnings", "EQUITY", "RETAINED_EARNINGS"],
  ["4000", "Sales - products", "REVENUE", "SALES_PRODUCTS"],
  ["4010", "Sales - application services", "REVENUE", "SALES_SERVICES"],
  ["4020", "Delivery income", "REVENUE", "DELIVERY_INCOME"],
  ["4100", "Other income", "REVENUE", "OTHER_INCOME"],
  ["5000", "Cost of goods sold", "EXPENSE", "COGS"],
  ["5100", "Direct materials - projects", "EXPENSE", "PROJECT_MATERIALS"],
  ["6000", "Salaries and wages", "EXPENSE", "SALARIES_EXPENSE"],
  ["6010", "Employer contributions", "EXPENSE", "EMPLOYER_CONTRIBUTIONS"],
  ["6020", "13th month pay", "EXPENSE", "THIRTEENTH_MONTH"],
  ["6030", "Allowances and benefits", "EXPENSE", "ALLOWANCES_EXPENSE"],
  ["6100", "Delivery expense", "EXPENSE", "DELIVERY_EXPENSE"],
  ["6200", "Utilities", "EXPENSE", "UTILITIES"],
  ["6300", "Repairs and maintenance", "EXPENSE"],
  ["6400", "Transportation and travel", "EXPENSE", "TRANSPORTATION"],
  ["6500", "Office supplies", "EXPENSE", "OFFICE_SUPPLIES"],
  ["6600", "Taxes and licenses", "EXPENSE"],
  ["6900", "Miscellaneous expense", "EXPENSE", "MISC_EXPENSE"],
];
