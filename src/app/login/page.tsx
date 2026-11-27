"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { QuantumMatrixCanvas } from "@/components/visuals/QuantumMatrixCanvas";
import { ClientApiError } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthContext";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { user, login } = useAuth();
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  useEffect(() => {
    if (user) {
      router.replace("/");
    }
  }, [user, router]);

  const onSubmit = async (values: LoginFormValues) => {
    setErrorMsg(null);
    try {
      await login(values.email, values.password);
      router.replace("/");
    } catch (err) {
      if (err instanceof ClientApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Unable to sign in. Check server connection.");
      }
    }
  };

  const fillDev = (email: string, password: string) => {
    setValue("email", email);
    setValue("password", password);
    setErrorMsg(null);
  };

  return (
    <div className="relative grid min-h-screen w-full grid-cols-1 lg:grid-cols-2">
      {/* Center 1px divider */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 left-1/2 z-20 hidden w-px bg-[#dde1e7] lg:block"
      />

      {/* Left Pane: Stark Clinical Typography + Auth Form */}
      <section className="bg-tech-grid relative flex flex-col justify-between p-6 sm:p-10 lg:p-12">
        {/* Top Brand Row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg
              width="26"
              height="26"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="2"
                y="2"
                width="24"
                height="24"
                stroke="#0b0c0f"
                strokeWidth="1.5"
              />
              <circle
                cx="14"
                cy="14"
                r="6.5"
                stroke="#0b0c0f"
                strokeWidth="1.4"
              />
              <circle cx="14" cy="14" r="1.8" fill="#06b6d4" />
            </svg>
            <span className="font-mono-tech text-xs font-semibold tracking-[0.18em] text-[#0b0c0f] uppercase">
              BIGBALLS.OS
            </span>
          </div>
          <div className="font-mono-tech hidden gap-5 text-[11px] tracking-[0.16em] text-[#5c6370] uppercase sm:flex">
            <span>// SESSIONS</span>
            <span>// ROTATION</span>
          </div>
        </div>

        {/* Center Hero + Form */}
        <div className="my-10 max-w-md">
          <div className="font-mono-tech text-[11px] tracking-[0.22em] text-[#5c6370] uppercase">
            // BIGBALLS SOCIAL OPERATIONS LAB
          </div>

          <h1 className="mt-4 text-4xl leading-[0.95] tracking-tight text-[#0b0c0f] sm:text-5xl lg:text-[54px]">
            <span className="block font-bold uppercase">MANAGING THE</span>
            <span className="block font-light italic">unforgettable.</span>
          </h1>

          <p className="font-mono-tech mt-5 text-xs leading-relaxed text-[#5c6370]">
            Deterministic doubles rotation, staggered court availability,
            Reclub duplicate resolution, and VND financial reconciliation for
            pickleball social sessions.
          </p>

          <TechBracketBox className="mt-7 p-5">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div>
                <label className="font-mono-tech block text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
                  // HOST EMAIL
                </label>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="admin@bigballs.local"
                  {...register("email")}
                  className="font-mono-tech mt-1.5 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs text-[#0b0c0f] focus:border-[#0b0c0f] focus:outline-none"
                />
                {errors.email ? (
                  <p className="font-mono-tech mt-1 text-[11px] text-rose-600">
                    {errors.email.message}
                  </p>
                ) : null}
              </div>

              <div>
                <label className="font-mono-tech block text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
                  // ACCESS KEY
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  {...register("password")}
                  className="font-mono-tech mt-1.5 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs text-[#0b0c0f] focus:border-[#0b0c0f] focus:outline-none"
                />
                {errors.password ? (
                  <p className="font-mono-tech mt-1 text-[11px] text-rose-600">
                    {errors.password.message}
                  </p>
                ) : null}
              </div>

              {errorMsg ? (
                <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                  {errorMsg}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <TechButton
                  type="submit"
                  variant="solid"
                  disabled={isSubmitting}
                  className="flex-1"
                >
                  {isSubmitting ? "AUTHENTICATING..." : "INITIALIZE SESSION"}
                </TechButton>
                <TechButton
                  type="button"
                  variant="bracket"
                  onClick={() => fillDev("admin@bigballs.local", "Admin123!")}
                >
                  DEV ADMIN
                </TechButton>
              </div>

              <div className="font-mono-tech flex flex-wrap gap-3 border-t border-[#dde1e7] pt-3 text-[10px] text-[#5c6370]">
                <span>QUICK FILL:</span>
                <button
                  type="button"
                  onClick={() => fillDev("mainhost@bigballs.local", "Host123!")}
                  className="cursor-pointer underline hover:text-[#0b0c0f]"
                >
                  Main Host
                </button>
                <button
                  type="button"
                  onClick={() => fillDev("subhost@bigballs.local", "Host123!")}
                  className="cursor-pointer underline hover:text-[#0b0c0f]"
                >
                  Sub-host
                </button>
              </div>
            </form>
          </TechBracketBox>
        </div>

        {/* Bottom 4 Bracketed Telemetry Stats */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <TechBracketBox className="p-3">
            <div className="text-xl font-bold tracking-tight">9M</div>
            <div className="font-mono-tech mt-0.5 text-[9px] tracking-[0.14em] text-[#5c6370] uppercase">
              TARGET QUOTA
            </div>
          </TechBracketBox>
          <TechBracketBox className="p-3">
            <div className="text-xl font-bold tracking-tight">&lt;10ms</div>
            <div className="font-mono-tech mt-0.5 text-[9px] tracking-[0.14em] text-[#5c6370] uppercase">
              PAIRING SOLVER
            </div>
          </TechBracketBox>
          <TechBracketBox className="p-3">
            <div className="text-xl font-bold tracking-tight">100%</div>
            <div className="font-mono-tech mt-0.5 text-[9px] tracking-[0.14em] text-[#5c6370] uppercase">
              HOST APPROVAL
            </div>
          </TechBracketBox>
          <TechBracketBox className="p-3">
            <div className="text-xl font-bold tracking-tight">VND</div>
            <div className="font-mono-tech mt-0.5 text-[9px] tracking-[0.14em] text-[#5c6370] uppercase">
              LOCAL LEDGER
            </div>
          </TechBracketBox>
        </div>
      </section>

      {/* Right Pane: Procedural Generative Matrix */}
      <section className="relative hidden min-h-[480px] bg-white lg:block">
        <QuantumMatrixCanvas />
      </section>
    </div>
  );
}
