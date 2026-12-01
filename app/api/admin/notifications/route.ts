import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireRole } from "@/lib/auth/require-auth";
import connectDB from "@/lib/db/mongoose";
import Notification from "@/models/Notification";
import { successResponse, errorResponse, errorResponseFromError } from "@/lib/utils/api-response";

type UiNotificationType = "pickup" | "payment" | "collector" | "system";

function mapType(type: string): UiNotificationType {
  if (type === "pickup_assigned") return "collector";
  if (type.startsWith("pickup")) return "pickup";
  if (type.startsWith("payment")) return "payment";
  return "system";
}

function authError(message: string) {
  if (message.includes("Authentication required")) {
    return errorResponse("Please login", [], 401);
  }
  if (message.includes("Insufficient permissions")) {
    return errorResponse("Admin access required", [], 403);
  }
  return null;
}

function serialize(n: {
  _id: mongoose.Types.ObjectId;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: Date;
  type: string;
  metadata?: Record<string, unknown> | null;
}) {
  const pickupId =
    typeof n.metadata?.pickupId === "string" ? n.metadata.pickupId : undefined;

  return {
    id: n._id.toString(),
    title: n.title,
    message: n.message,
    read: n.isRead,
    time: n.createdAt,
    type: mapType(n.type),
    pickupId,
  };
}

export async function GET() {
  try {
    const sessionUser = await requireRole("admin");

    await connectDB();

    const recipient = new mongoose.Types.ObjectId(sessionUser.id);

    const [items, unreadCount] = await Promise.all([
      Notification.find({ recipient })
        .sort({ createdAt: -1 })
        .limit(50)
        .select("title message isRead createdAt type metadata")
        .lean(),
      Notification.countDocuments({ recipient, isRead: false }),
    ]);

    return successResponse("Notifications retrieved successfully", {
      items: items.map((n) =>
        serialize(n as Parameters<typeof serialize>[0])
      ),
      unreadCount,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to retrieve notifications";

    return authError(message) || errorResponse(message, [], 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUser = await requireRole("admin");

    await connectDB();

    const recipient = new mongoose.Types.ObjectId(sessionUser.id);
    const body = await request.json().catch(() => null);

    // Mark all as read (admin "Mark All Read" button).
    if (body?.all === true) {
      await Notification.updateMany(
        { recipient, isRead: false },
        { $set: { isRead: true, readAt: new Date() } }
      );
      return successResponse("All notifications marked as read", {
        unreadCount: 0,
      });
    }

    const id = typeof body?.id === "string" ? body.id : "";
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return errorResponse("Invalid notification id", [], 400);
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: new mongoose.Types.ObjectId(id), recipient },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    )
      .select("title message isRead createdAt type metadata")
      .lean();

    if (!updated) {
      return errorResponse("Notification not found", [], 404);
    }

    const unreadCount = await Notification.countDocuments({
      recipient,
      isRead: false,
    });

    return successResponse("Notification marked as read", {
      notification: serialize(updated as Parameters<typeof serialize>[0]),
      unreadCount,
    });
  } catch (error: unknown) {
    return (
      authError(error instanceof Error ? error.message : "") ||
      errorResponseFromError(error, "Failed to update notification")
    );
  }
}
