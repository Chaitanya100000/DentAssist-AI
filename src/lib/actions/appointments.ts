"use server";

import { auth, currentUser } from "@clerk/nextjs/server";
import { prisma } from "../prisma";
import { AppointmentStatus } from "@prisma/client";

function transformAppointment(appointment: any) {
  return {
    ...appointment,
    patientName:
      `${appointment.user.firstName || ""} ${appointment.user.lastName || ""}`.trim(),
    patientEmail: appointment.user.email,
    doctorName: appointment.doctor.name,
    doctorImageUrl: appointment.doctor.imageUrl || "",
    date: appointment.date.toISOString().split("T")[0],
  };
}

async function getAuthenticatedUser() {
  const { userId } = await auth();

  if (!userId) {
    throw new Error("You must be authenticated");
  }

  const user = await prisma.user.findUnique({
    where: { clerkId: userId },
  });

  if (!user) {
    throw new Error(
      "User not found. Please ensure your account is properly set up.",
    );
  }

  return user;
}

async function requireAdmin() {
  const user = await currentUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  if (user.publicMetadata.role !== "admin") {
    throw new Error("Access denied. Admin only.");
  }

  return user;
}

export async function getAppointments() {
  try {
    await requireAdmin();

    const appointments = await prisma.appointment.findMany({
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        doctor: {
          select: {
            name: true,
            imageUrl: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return appointments.map(transformAppointment);
  } catch (error) {
    console.error("Error fetching appointments:", error);
    throw error;
  }
}

export async function getUserAppointments() {
  try {
    const user = await getAuthenticatedUser();

    const appointments = await prisma.appointment.findMany({
      where: { userId: user.id },
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        doctor: {
          select: {
            name: true,
            imageUrl: true,
          },
        },
      },
      orderBy: [{ date: "asc" }, { time: "asc" }],
    });

    return appointments.map(transformAppointment);
  } catch (error) {
    console.error("Error fetching user appointments:", error);
    throw error;
  }
}

export async function getUserAppointmentStats() {
  try {
    const user = await getAuthenticatedUser();

    const [totalCount, completedCount] = await Promise.all([
      prisma.appointment.count({
        where: {
          userId: user.id,
        },
      }),

      prisma.appointment.count({
        where: {
          userId: user.id,
          status: "COMPLETED",
        },
      }),
    ]);

    return {
      totalAppointments: totalCount,
      completedAppointments: completedCount,
    };
  } catch (error) {
    console.error("Error fetching user appointment stats:", error);
    throw error;
  }
}

export async function getBookedTimeSlots(doctorId: string, date: string) {
  try {
    await getAuthenticatedUser();

    const startDate = new Date(`${date}T00:00:00.000Z`);

    if (isNaN(startDate.getTime())) {
      throw new Error("Invalid appointment date");
    }

    const endDate = new Date(startDate);
    endDate.setUTCDate(endDate.getUTCDate() + 1);

    const appointments = await prisma.appointment.findMany({
      where: {
        doctorId,
        date: {
          gte: startDate,
          lt: endDate,
        },
        status: {
          in: ["CONFIRMED", "COMPLETED"],
        },
      },
      select: {
        time: true,
      },
    });

    return appointments.map((appointment) => appointment.time);
  } catch (error) {
    console.error("Error fetching booked time slots:", error);
    throw error;
  }
}

interface BookAppointmentInput {
  doctorId: string;
  date: string;
  time: string;
  reason?: string;
}

export async function bookAppointment(input: BookAppointmentInput) {
  try {
    const user = await getAuthenticatedUser();

    if (!input.doctorId || !input.date || !input.time) {
      throw new Error("Doctor, date, and time are required");
    }

    const appointmentDate = new Date(input.date);

    if (isNaN(appointmentDate.getTime())) {
      throw new Error("Invalid appointment date");
    }

    const existingAppointment = await prisma.appointment.findFirst({
      where: {
        doctorId: input.doctorId,
        date: appointmentDate,
        time: input.time,
        status: {
          in: ["CONFIRMED", "COMPLETED"],
        },
      },
    });

    if (existingAppointment) {
      throw new Error("This time slot is already booked");
    }

    const appointment = await prisma.appointment.create({
      data: {
        userId: user.id,
        doctorId: input.doctorId,
        date: appointmentDate,
        time: input.time,
        reason: input.reason || "General consultation",
        status: "CONFIRMED",
      },
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        doctor: {
          select: {
            name: true,
            imageUrl: true,
          },
        },
      },
    });

    return transformAppointment(appointment);
  } catch (error) {
    console.error("Error booking appointment:", error);
    throw error;
  }
}

export async function updateAppointmentStatus(input: {
  id: string;
  status: AppointmentStatus;
}) {
  try {
    await requireAdmin();

    const appointment = await prisma.appointment.update({
      where: {
        id: input.id,
      },
      data: {
        status: input.status,
      },
    });

    return appointment;
  } catch (error) {
    console.error("Error updating appointment:", error);
    throw error;
  }
}
