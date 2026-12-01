import { requireRole } from "@/lib/auth/require-auth";
import connectDB from "@/lib/db/mongoose";
import User from "@/models/User";
import Pickup from "@/models/Pickup";
import { istDayRange, todayIstKey } from "@/lib/utils/timezone";
import { successResponse, errorResponseFromError } from "@/lib/utils/api-response";

const PENDING_STATUSES = [
  "scheduled",
  "assigned",
  "accepted",
  "on_the_way",
  "arrived",
  "weighing",
  "payment_pending",
] as const;

export async function GET() {
  try {
    await requireRole("admin");
    await connectDB();

    const { start, end } = istDayRange(todayIstKey());

    const [
      totalPickups,
      pendingPickups,
      completedPickups,
      activeCollectors,
      totalCustomers,
      revenueResult,
      activityResult,
      collectors,
    ] = await Promise.all([
      Pickup.countDocuments({}),
      Pickup.countDocuments({ status: { $in: [...PENDING_STATUSES] } }),
      Pickup.countDocuments({ status: "completed" }),
      User.countDocuments({ role: "collector", isActive: true }),
      User.countDocuments({ role: "user" }),
      Pickup.aggregate<{ total: number }>([
        {
          $match: {
            status: "completed",
            updatedAt: { $gte: start, $lt: end },
          },
        },
        { $group: { _id: null, total: { $sum: { $ifNull: ["$actualAmount", 0] } } } },
      ]),
      Pickup.aggregate<{ _id: string; count: number }>([
        { $match: { scheduledDate: { $gte: start, $lt: end } } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      User.find({ role: "collector", isActive: true })
        .select("name email phone collectorId mustChangePassword createdAt")
        .sort({ name: 1 })
        .lean(),
    ]);

    const todayRevenue = revenueResult[0]?.total ?? 0;

    const activityMap = new Map(activityResult.map((a) => [a._id, a.count]));
    const activity = {
      scheduled: activityMap.get("scheduled") ?? 0,
      assigned: activityMap.get("assigned") ?? 0,
      accepted: activityMap.get("accepted") ?? 0,
      onTheWay: activityMap.get("on_the_way") ?? 0,
      completed: activityMap.get("completed") ?? 0,
      cancelled: activityMap.get("cancelled") ?? 0,
    };

    const collectorIds = collectors.map((c) => c._id);
    const [collectorPickupStats, collectorTodayStats] = await Promise.all([
      Pickup.aggregate<{ _id: typeof collectorIds[number]; totalCompleted: number }>([
        { $match: { collector: { $in: collectorIds }, status: "completed" } },
        { $group: { _id: "$collector", totalCompleted: { $sum: 1 } } },
      ]),
      Pickup.aggregate<{ _id: typeof collectorIds[number]; today: number; completedToday: number }>([
        {
          $match: {
            collector: { $in: collectorIds },
            scheduledDate: { $gte: start, $lt: end },
          },
        },
        {
          $group: {
            _id: "$collector",
            today: { $sum: 1 },
            completedToday: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const completedByCollector = new Map(collectorPickupStats.map((s) => [s._id.toString(), s.totalCompleted]));
    const todayByCollector = new Map(collectorTodayStats.map((s) => [s._id.toString(), s]));

    const collectorCards = collectors.map((c) => {
      const id = c._id.toString();
      const todayStats = todayByCollector.get(id);
      const activeToday = todayStats?.today ?? 0;
      const completedToday = todayStats?.completedToday ?? 0;

      // Simple derived status: on pickup if has open work today, else available
      const openToday = activeToday - completedToday;
      const status = openToday > 0 ? ("on_pickup" as const) : ("available" as const);

      return {
        id,
        name: c.name,
        phone: c.phone,
        email: c.email || "",
        collectorId: c.collectorId,
        todayPickups: activeToday,
        completedToday,
        totalCompleted: completedByCollector.get(id) ?? 0,
        status,
        joinedDate: c.createdAt ? new Date(c.createdAt).toISOString().slice(0, 10) : "",
        // No rating system in DB — show placeholder neutral value
        rating: 0,
      };
    });

    return successResponse("Dashboard stats fetched successfully", {
      stats: {
        totalPickups,
        pendingPickups,
        completedPickups,
        activeCollectors,
        totalCustomers,
        todayRevenue,
      },
      activity,
      collectors: collectorCards,
    });
  } catch (error: unknown) {
    return errorResponseFromError(error, "Failed to fetch dashboard stats");
  }
}
