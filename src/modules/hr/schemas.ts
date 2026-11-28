import { z } from "zod";

import { normalizeEmployeeNo } from "@/lib/auth/identifiers";
import { isYmd } from "@/lib/dates";
import { pesosToCentavos } from "@/lib/money";

const ymd = z.string().refine(isYmd, "Use a valid date.");
const optText = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));
const optYmd = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isYmd(v), "Use a valid date.");
const pesos = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v) => (v === undefined || v === "" ? null : pesosToCentavos(v)))
  .refine((v) => v === null || v >= 0, "Amount can't be negative.");
const phMobile = optText(20).refine(
  (v) => v === null || /^(\+?63|0)9\d{9}$/.test(v.replace(/[\s-]/g, "")),
  "Use a PH mobile number, e.g. 0917 123 4567.",
);

export const personalSchema = z.object({
  lastName: z.string().trim().min(1, "Last name is required.").max(80),
  firstName: z.string().trim().min(1, "First name is required.").max(80),
  middleName: optText(80),
  suffix: optText(10),
  nickname: optText(40),
  birthDate: optYmd,
  sex: z.enum(["MALE", "FEMALE"]).optional().nullable(),
  civilStatus: z
    .enum(["SINGLE", "MARRIED", "WIDOWED", "SEPARATED", "ANNULLED"])
    .optional()
    .nullable(),
  address: optText(300),
  mobile: phMobile,
  personalEmail: z
    .union([z.literal(""), z.email("Use a valid email.")])
    .optional()
    .transform((v) => v || null),
  emergencyContactName: optText(120),
  emergencyContactRelation: optText(40),
  emergencyContactPhone: optText(20),
});

export const employmentSchema = z.object({
  /** Existing CPPMI number (imports); generated when blank. 7-digit legacy form is normalized. */
  employeeNo: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? normalizeEmployeeNo(v) : null))
    .refine(
      (v) => v === null || /^\d{6,7}$/.test(v),
      "Employee no. is the year hired + sequence, e.g. 202540.",
    ),
  departmentId: z.string().min(1, "Pick a department."),
  positionId: optText(40),
  supervisorId: optText(40),
  scheduleId: optText(40),
  status: z
    .enum(["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED"])
    .default("PROBATIONARY"),
  dateHired: ymd,
  probationEndDate: optYmd,
  isApplicatorField: z.boolean().default(false),
});

export const compensationSchema = z.object({
  payBasis: z.enum(["MONTHLY", "DAILY", "HOURLY"]),
  rate: pesos.refine((v) => v !== null && v > 0, "Enter the pay rate."),
  allowancePerCutoff: pesos,
  taxExempt: z.boolean().default(false),
});

export const governmentSchema = z.object({
  tin: optText(20),
  sss: optText(20),
  philhealth: optText(20),
  pagibig: optText(20),
  bankName: optText(60),
  bankAccount: optText(30),
});

export const accountSchema = z.object({
  createAccount: z.boolean().default(true),
  email: z
    .union([z.literal(""), z.email("Use a valid email.")])
    .optional()
    .transform((v) => v || null),
  roleKey: z.string().default("APPLICATOR"),
});

export const newEmployeeSchema = z.object({
  personal: personalSchema,
  employment: employmentSchema,
  compensation: compensationSchema,
  government: governmentSchema,
  account: accountSchema,
});
export type NewEmployeeInput = z.input<typeof newEmployeeSchema>;

export const evaluationSchema = z.object({
  employeeId: z.string().min(1),
  month: z.coerce
    .number()
    .int()
    .refine((m) => [3, 5, 6].includes(m)),
  evaluatedOn: ymd,
  scores: z
    .array(
      z.object({
        criterion: z.string().min(1).max(120),
        score: z.coerce.number().int().min(1).max(5),
        comment: z.string().max(500).optional(),
      }),
    )
    .min(1)
    .max(15),
  comments: optText(2000),
  recommendation: z
    .enum(["REGULARIZE", "EXTEND_NOT_ALLOWED", "DO_NOT_REGULARIZE"])
    .optional()
    .nullable(),
});

export const separationSchema = z.object({
  employeeId: z.string().min(1),
  reason: z.enum([
    "RESIGNATION",
    "END_OF_CONTRACT",
    "TERMINATION_JUST_CAUSE",
    "TERMINATION_AUTHORIZED_CAUSE",
    "RETIREMENT",
    "DECEASED",
  ]),
  lastWorkingDay: ymd,
  noticeGivenOn: optYmd,
  noticeReceivedOn: optYmd,
  remarks: optText(1000),
});

export const changeSchema = z.object({
  employeeId: z.string().min(1),
  effectiveDate: ymd,
  reason: z.string().trim().min(3, "Give a reason.").max(500),
  status: z.enum(["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED"]).optional(),
  positionId: z.string().optional(),
  departmentId: z.string().optional(),
  payBasis: z.enum(["MONTHLY", "DAILY", "HOURLY"]).optional(),
  rate: pesos,
});

export const PROBATION_CRITERIA = [
  "Quality of work",
  "Productivity and speed",
  "Knowledge of the job and products",
  "Safety and PPE compliance",
  "Attendance and punctuality",
  "Teamwork and attitude",
  "Follows instructions and company rules",
] as const;
