import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ApiError } from "./errors";

interface PgLikeError {
  code?: string;
  constraint?: string;
  detail?: string;
}

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
      { status: error.status },
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload",
          details: error.flatten(),
        },
      },
      { status: 400 },
    );
  }

  const pgErr = error as PgLikeError | null;
  if (pgErr && typeof pgErr === "object" && typeof pgErr.code === "string") {
    if (pgErr.code === "23505") {
      return NextResponse.json(
        {
          error: {
            code: "CONFLICT",
            message: "A record with this unique value already exists",
            details: { constraint: pgErr.constraint },
          },
        },
        { status: 409 },
      );
    }
    if (pgErr.code === "23514" || pgErr.code === "23503") {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Database constraint validation failed",
            details: { constraint: pgErr.constraint },
          },
        },
        { status: 400 },
      );
    }
  }

  console.error("[API_ERROR]", error);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred",
      },
    },
    { status: 500 },
  );
}
