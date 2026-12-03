/**
 * 휴대폰 알아보기. 수업 교체(교체 화면·대강·자습·과목/교사 수정·교체 불가)는 PC에서만 한다.
 * 휴대폰에서는 시간표·신청 내역·바뀐 수업을 보기만 한다.
 */

/** 휴대폰 브라우저의 User-Agent(태블릿은 빼고). iPad 는 PC 처럼 알리므로 걸리지 않는다 */
const PHONE_UA = /iPhone|iPod|Android.+Mobile|Windows Phone|IEMobile|Opera Mini|BlackBerry|Mobile.+Firefox/i;

export function isPhoneUA(ua: string | null | undefined): boolean {
  return !!ua && PHONE_UA.test(ua);
}

/** 'PC 버전 사이트'로 열어 User-Agent 가 PC 처럼 보여도 걸리게: 손가락으로 누르고 화면이 휴대폰 크기 */
export const PHONE_MEDIA = "(pointer: coarse) and (max-width: 767px), (pointer: coarse) and (max-height: 500px)";

export const PC_ONLY_MESSAGE = "수업 교체는 PC에서만 할 수 있습니다.";
/** 신청 처리·복무처럼 시간표를 바꾸는 다른 일(휴대폰에서 양식 대신 보여 줌) */
export const PC_ONLY_SHORT = "PC에서만 할 수 있습니다.";
