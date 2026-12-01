import mongoose from "mongoose";
import { NextRequest } from "next/server";
import { requireRole } from "@/lib/auth/require-auth";
import connectDB from "@/lib/db/mongoose";
import User from "@/models/User";
import Pickup from "@/models/Pickup";
import { successResponse, errorResponse, errorResponseFromError } from "@/lib/utils/api-response";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireRole("admin");
    await connectDB();

    const { id } = await params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return errorResponse("Invalid customer id", [], 400);
    }

    const user = await User.findById(id)
      .select("name email phone role isActive isVerified lastLoginAt createdAt")
      .lean();

    if (!user || user.role !== "user") {
      return errorResponse("Customer not found", [], 404);
    }

    const [statsResult, pickups] = await Promise.all([
      Pickup.aggregate<{ total: number; completed: number; cancelled: number; earned: number }>([
        { $match: { customer: user._id } },
        {
          $group: {
            _id: null,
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
      ]),
      Pickup.find({ customer: user._id })
        .sort({ scheduledDate: -1, createdAt: -1 })
        .select("pickupId status scheduledDate items estimatedAmount actualAmount address createdAt")
        .lean(),
    ]);

    const stats = statsResult[0];
    const latestAddress = pickups[0]?.address;

    const customer = {
      id: user._id.toString(),
      name: user.name,
      phone: user.phone,
      email: user.email || "",
      status: user.isActive ? ("active" as const) : ("inactive" as const),
      isVerified: user.isVerified,
      lastLoginAt: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
      joinedDate: user.createdAt ? new Date(user.createdAt).toISOString().slice(0, 10) : "",
      totalPickups: stats?.total ?? 0,
      completedPickups: stats?.completed ?? 0,
      cancelledPickups: stats?.cancelled ?? 0,
      totalEarned: stats?.earned ?? 0,
      address: latestAddress
        ? [latestAddress.houseFlatBuilding, latestAddress.streetArea, latestAddress.city]
            .filter(Boolean)
            .join(", ")
        : "",
      city: latestAddress?.city || "",
    };

    const customerPickups = pickups.map((p) => ({
      id: p.pickupId,
      date: new Date(p.scheduledDate).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      categories: (p.items || []).map((i: { categoryName: string }) => i.categoryName).filter(Boolean),
      estimatedAmount: `₹${(p.estimatedAmount || 0).toLocaleString("en-IN")}`,
      finalAmount: p.status === "completed" ? p.actualAmount || 0 : null,
      status: p.status,
      createdAt: p.createdAt,
    }));

    return successResponse("Customer fetched successfully", {
      customer,
      pickups: customerPickups,
    });
  } catch (error: unknown) {
    return errorResponseFromError(error, "Failed to fetch customer");
  }
}
