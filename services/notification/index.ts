import mongoose from "mongoose";
import Notification, { INotification } from "@/models/Notification";
import User from "@/models/User";
import connectDB from "@/lib/db/mongoose";
import { ApiError } from "@/lib/utils/api-error";

export interface CreateNotificationInput {
  recipient: string;
  type: INotification["type"];
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}

export async function createNotification(
  input: CreateNotificationInput
): Promise<INotification> {
  if (!mongoose.Types.ObjectId.isValid(input.recipient)) {
    throw new ApiError(400, "Invalid notification recipient", "INVALID_RECIPIENT");
  }

  await connectDB();

  return Notification.create({
    recipient: new mongoose.Types.ObjectId(input.recipient),
    type: input.type,
    title: input.title,
    message: input.message,
    isRead: false,
    metadata: input.metadata,
  });
}

/**
 * Fan a notification out to every active admin. Best-effort: failures are
 * logged and never bubble up so the triggering business write still succeeds.
 */
export async function createNotificationsForAdmins(input: {
  type: INotification["type"];
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await connectDB();
    const admins = await User.find({ role: "admin", isActive: true })
      .select("_id")
      .lean();
    if (admins.length === 0) return;

    await Notification.insertMany(
      admins.map((admin) => ({
        recipient: admin._id,
        type: input.type,
        title: input.title,
        message: input.message,
        isRead: false,
        metadata: input.metadata,
      }))
    );
  } catch (error) {
    console.error("Failed to create admin notifications:", error);
  }
}

const notificationService = { createNotification, createNotificationsForAdmins };
export default notificationService;
