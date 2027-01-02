"use client";

/** How a deal goes from the first request to the payment. The app's screen, for a computer. */
import Image from "next/image";
import { HOW_IT_WORKS } from "@influnet/core";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { useAuthStore } from "@/store/auth-store";

const PICTURE: Record<string, string> = { link: "eyes", request: "deal", chat: "chat", project: "plan", paid: "coin", better: "trophy" };

export default function HowItWorksPage() {
  const role = useAuthStore((s) => s.user?.role);
  if (!role) return null;
  const creator = role === "influencer";
  return (
    <div className="mx-auto max-w-3xl space-y-6 pt-6">
      <PageHeader
        title={creator ? "Bring your brand deals here" : "Your creator projects, in one place"}
        subtitle={creator ? "Influnet runs your deals from the first message to the payment." : "Work with a creator you already like, from the first request to the final payment."}
      />
      <Card className="p-5 sm:p-7">
        <ol>
          {(creator ? HOW_IT_WORKS.creator : HOW_IT_WORKS.brand).map((step, i, all) => (
            <li key={step.key} className="flex gap-4">
              <div className="flex flex-col items-center">
                <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-surface-muted">
                  <Image src={`/projects/${PICTURE[step.key]}.webp`} alt="" width={40} height={40} className="size-10 object-contain" />
                </span>
                {i < all.length - 1 && <span className="min-h-4 w-0.5 flex-1 bg-hairline" aria-hidden />}
              </div>
              <div className="pb-6 pt-1">
                <h2 className="text-base font-semibold text-content">{i + 1}. {step.title}</h2>
                <p className="mt-0.5 text-sm text-content-soft">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <ButtonLink href={creator ? "/dashboard/profile" : "/dashboard/find-creator"} variant="brand" size="xl">
          {creator ? "See your page" : "Find a creator"}
        </ButtonLink>
      </Card>
    </div>
  );
}
