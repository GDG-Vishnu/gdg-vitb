import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Award, ArrowLeft, Calendar } from "lucide-react";
import Footer from "@/components/footer/Footer";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Certificates",
  description:
    "View and verify your GDG On Campus VITB event and workshop certificates.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function CertificatesPage() {
  return (
    <div className="min-h-screen flex flex-col justify-between font-productSans">
      <main className="mx-auto w-full max-w-4xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="rounded-3xl border-2 border-black bg-white p-8 sm:p-12 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] text-center space-y-6">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-black bg-[#FEF7E0] shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
            <Award className="h-8 w-8 text-amber-600" />
          </div>

          <div className="space-y-2">
            <h1 className="text-3xl sm:text-4xl font-bold text-black">
              Certificates
            </h1>
            <p className="mx-auto max-w-xl text-base sm:text-lg text-gray-600">
              GDG On Campus VITB event and workshop certificates will be
              available here.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Button
              asChild
              className="border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 transition-all"
            >
              <Link href="/" className="inline-flex items-center gap-2">
                <ArrowLeft className="h-4 w-4" />
                Back to Home
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 transition-all"
            >
              <Link href="/events" className="inline-flex items-center gap-2">
                <Calendar className="h-4 w-4" />
                Explore Events
              </Link>
            </Button>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
