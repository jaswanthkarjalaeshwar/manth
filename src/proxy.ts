import { NextResponse, type NextRequest } from "next/server";
import { demoAllows, publicDemo } from "./demo/mode.ts";

/** On the public demo everything that is not on the short list does not exist. Locally this does nothing. */
export function proxy(req: NextRequest) {
  if (!publicDemo() || demoAllows(req.nextUrl.pathname, req.method)) return NextResponse.next();
  return new NextResponse("Not found", { status: 404 });
}
