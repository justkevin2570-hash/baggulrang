import "server-only";
import { headers } from "next/headers";
import { isPhoneUA, PC_ONLY_SHORT } from "@/lib/device";
import { failed, type FormResult } from "@/lib/formResult";
import { josa } from "@/lib/josa";

/** 지금 요청이 휴대폰에서 왔는지(User-Agent) */
export async function isPhone(): Promise<boolean> {
  return isPhoneUA((await headers()).get("user-agent"));
}

/** 휴대폰이면 거절 결과, 아니면 null(신청 처리·복무 같은 서버 동작 맨 앞에서) */
export async function phoneRefusal(what: string): Promise<FormResult | null> {
  return (await isPhone()) ? failed(`${josa(what, "은/는")} ${PC_ONLY_SHORT}`) : null;
}
