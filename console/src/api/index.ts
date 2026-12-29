import { axiosInstance } from "@halo-dev/api-client";
import type { AxiosRequestConfig, AxiosResponse } from "axios";
import {
  ConsoleApiMomentHaloRunV1alpha1MomentApi,
  MomentV1alpha1Api,
  UcApiMomentHaloRunV1alpha1MomentApi,
} from "./generated";

/**
 * Aggregated usage count for a single moment tag returned by the console summary endpoint.
 */
export interface MomentTagStat {
  name: string;
  count: number;
}

/**
 * Console overview summary returned by `GET /apis/console.api.moment.halo.run/v1alpha1/moments/summary`.
 */
export interface MomentSummary {
  total: number;
  publicCount: number;
  privateCount: number;
  pendingCount: number;
  mediaCount: number;
  activeDays: number;
  dailyCounts: Record<string, number>;
  tags: MomentTagStat[];
}

export interface FetchMomentsSummaryParams {
  days?: number;
  timezone?: string;
  endDate?: string;
}

const momentsCoreApiClient = {
  moment: new MomentV1alpha1Api(undefined, "", axiosInstance),
};

const momentsConsoleApiClient = {
  moment: new ConsoleApiMomentHaloRunV1alpha1MomentApi(undefined, "", axiosInstance),
};

const momentsUcApiClient = {
  moment: new UcApiMomentHaloRunV1alpha1MomentApi(undefined, "", axiosInstance),
};

/**
 * Fetches aggregated console summary metrics, tag counts, and daily heatmap counts.
 *
 * @param params Optional trailing day window and IANA timezone identifier.
 * @param options Optional Axios request config.
 * @returns Axios response containing the aggregated {@link MomentSummary}.
 * @example
 * ```ts
 * const { data } = await fetchMomentsSummary({ days: 84, timezone: "Asia/Shanghai" });
 * ```
 */
function fetchMomentsSummary(
  params?: FetchMomentsSummaryParams,
  options?: AxiosRequestConfig
): Promise<AxiosResponse<MomentSummary>> {
  return axiosInstance.get<MomentSummary>(
    "/apis/console.api.moment.halo.run/v1alpha1/moments/summary",
    {
      ...options,
      params: {
        ...options?.params,
        days: params?.days,
        timezone: params?.timezone,
        endDate: params?.endDate,
      },
    }
  );
}

/**
 * Fetches aggregated personal summary metrics for the currently signed-in User Center user.
 *
 * @param params Optional trailing day window and IANA timezone identifier.
 * @param options Optional Axios request config.
 * @returns Axios response containing only the current user's {@link MomentSummary}.
 * @example
 * ```ts
 * const { data } = await fetchMyMomentsSummary({ days: 84, timezone: "Asia/Shanghai" });
 * ```
 */
function fetchMyMomentsSummary(
  params?: FetchMomentsSummaryParams,
  options?: AxiosRequestConfig
): Promise<AxiosResponse<MomentSummary>> {
  return axiosInstance.get<MomentSummary>("/apis/uc.api.moment.halo.run/v1alpha1/moments/summary", {
    ...options,
    params: {
      ...options?.params,
      days: params?.days,
      timezone: params?.timezone,
      endDate: params?.endDate,
    },
  });
}

export {
  fetchMomentsSummary,
  fetchMyMomentsSummary,
  momentsConsoleApiClient,
  momentsCoreApiClient,
  momentsUcApiClient,
};
