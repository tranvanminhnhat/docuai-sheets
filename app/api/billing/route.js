import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import {
  PLANS,
  canExtractInvoice,
  estimateMinutesSaved,
  getCurrentPeriodMonth,
  getPlanConfig,
  isUpgradePlan,
} from "@/lib/plans";

export async function GET(request) {
  if (!request.headers.get("cookie")) {
    return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
  }

  try {
    const { configured, user, supabase } = await getAuthenticatedUser();
    if (!configured) {
      return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
    }
    if (!user) {
      return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    const periodMonth = getCurrentPeriodMonth();

    const [subscriptionResult, usageResult, requestResult] = await Promise.all([
      supabase
        .from("subscriptions")
        .select("plan, status, current_period_end")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("usage_monthly")
        .select("extracted_count")
        .eq("user_id", user.id)
        .eq("period_month", periodMonth)
        .maybeSingle(),
      supabase
        .from("upgrade_requests")
        .select("id, requested_plan, status, created_at")
        .eq("user_id", user.id)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (subscriptionResult.error) throw subscriptionResult.error;
    if (usageResult.error) throw usageResult.error;
    if (requestResult.error) throw requestResult.error;

    const subscription = subscriptionResult.data;
    const planConfig = getPlanConfig(
      subscription?.status === "active" || !subscription ? subscription?.plan : "free"
    );
    const used = Number(usageResult.data?.extracted_count || 0);
    const { allowed, remaining } = canExtractInvoice({
      used,
      limit: planConfig.monthlyLimit,
    });

    return NextResponse.json({
      billing: {
        plan: planConfig.id,
        planName: planConfig.name,
        status: subscription?.status || "active",
        periodMonth,
        used,
        limit: planConfig.monthlyLimit,
        remaining,
        canExtract: allowed,
        batchLimit: planConfig.batchLimit,
        minutesSaved: estimateMinutesSaved(used),
        pendingRequest: requestResult.data || null,
        plans: Object.values(PLANS),
      },
    });
  } catch (error) {
    console.error("Load billing status failed:", error);
    return NextResponse.json(
      { error: "Could not load plan usage. Apply the subscriptions migration in Supabase and try again." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const { configured, user, supabase } = await getAuthenticatedUser();
    if (!configured) {
      return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
    }
    if (!user) {
      return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    const body = await request.json();
    const requestedPlan = typeof body?.plan === "string" ? body.plan.trim().toLowerCase() : "";
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";

    if (!isUpgradePlan(requestedPlan)) {
      return NextResponse.json(
        { error: "Please choose Starter or Business to request an upgrade." },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("upgrade_requests")
      .insert({
        user_id: user.id,
        requested_plan: requestedPlan,
        note: note || null,
        status: "pending",
      })
      .select("id, requested_plan, status, created_at")
      .single();

    if (error) throw error;

    return NextResponse.json({
      success: true,
      request: data,
      message: `Upgrade request for ${PLANS[requestedPlan].name} saved.`,
    });
  } catch (error) {
    console.error("Create upgrade request failed:", error);
    return NextResponse.json(
      { error: "Could not submit upgrade request. Please try again." },
      { status: 500 }
    );
  }
}
