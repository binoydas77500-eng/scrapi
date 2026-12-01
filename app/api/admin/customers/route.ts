import mongoose from "mongoose";
import { NextRequest } from "next/server";
import { requireRole } from "@/lib/auth/require-auth";
import connectDB from "@/lib/db/mongoose";
import User from "@/models/User";
import Pickup from "@/models/Pickup";
import { successResponse, errorResponseFromError } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    await requireRole("admin");
    await connectDB();

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get("search") || "").trim();
    const status = searchParams.get("status") || "all";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "100", 10)));

    const query: Record<string, unknown> = { role: "user" };

    if (status === "active") query.isActive = true;
    if (status === "inactive") query.isActive = false;

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      query.$or = [{ name: regex }, { email: regex }, { phone: regex }];
    }

    const [users, total] = await Promise.all([
      User.find(query)
        .select("name email phone isActive isVerified lastLoginAt createdAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(query),
    ]);

    const userIds = users.map((u) => u._id);

    const pickupStats = await Pickup.aggregate<{ _id: mongoose.Types.ObjectId; total: number; completed: number; cancelled: number; earned: number }>([
      { $match: { customer: { $in: userIds } } },
      {
        $group: {
          _id: "$customer",
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
          earned: {
            $sum: {
              $cond: [
                { $eq: ["$status", "completed"] },
                { $ifNull: ["$actualAmount", 0] },
                0,
              ],
            },
          },
        },
      },
    ]);

    const statsByUser = new Map(pickupStats.map((s) => [s._id.toString(), s]));

    // Latest address per customer (for display)
    const latestAddresses = await Pickup.aggregate<{ _id: mongoose.Types.ObjectId; address: { houseFlatBuilding?: string; streetArea?: string; city?: string } }>([
      { $match: { customer: { $in: userIds } } },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: "$customer",
          address: { $first: "$address" },
        },
      },
    ]);
    const addressByUser = new Map(latestAddresses.map((a) => [a._id.toString(), a.address]));

    const customers = users.map((u) => {
      const id = u._id.toString();
      const stats = statsByUser.get(id);
      const address = addressByUser.get(id);
      const addressLine = address
        ? [address.houseFlatBuilding, address.streetArea, address.city].filter(Boolean).join(", ")
        : "";

      return {
        id,
        name: u.name,
        phone: u.phone,
        email: u.email || "",
        totalPickups: stats?.total ?? 0,
        completedPickups: stats?.completed ?? 0,
        cancelledPickups: stats?.cancelled ?? 0,
        totalEarned: stats?.earned ?? 0,
        joinedDate: u.createdAt ? new Date(u.createdAt).toISOString().slice(0, 10) : "",
        lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
        status: u.isActive ? ("active" as const) : ("inactive" as const),
        isVerified: u.isVerified,
        address: addressLine,
        city: address?.city || "",
      };
    });

    return successResponse("Customers fetched successfully", {
      customers,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error: unknown) {
    return errorResponseFromError(error, "Failed to fetch customers");
  }
}
