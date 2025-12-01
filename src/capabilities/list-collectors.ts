import { HttpClient } from '@dynatrace-sdk/http-client';
import { executeDql } from './execute-dql';

/**
 * List all OpenTelemetry Collectors that are sending self-monitoring metrics to Dynatrace
 * @param dtClient Dynatrace HTTP Client
 * @param timeframe Timeframe to look for active collectors (e.g., '1h', '24h', '7d'). Default: '1h'
 * @returns DQL query result with collector instances, names, and uptime
 */
export const listCollectors = async (dtClient: HttpClient, timeframe: string = '1h') => {
  const dql = `
    timeseries {
      uptime = max(otelcol_process_uptime)
    }, from: now()-${timeframe}, to: now(), by: {service.instance.id, service.name}
    | fieldsAdd uptime_seconds = arraySum(uptime)
    | sort service.instance.id asc
  `;

  return await executeDql(dtClient, {
    query: dql,
    maxResultRecords: 1000,
    maxResultBytes: 1 * 1024 * 1024, // 1MB - very low cost
  });
};

/**
 * List dropped data (spans, metrics, logs) per OpenTelemetry Collector
 * @param dtClient Dynatrace HTTP Client
 * @param timeframe Timeframe to analyze (e.g., '1h', '24h', '7d'). Default: '1h'
 * @param instanceFilter Optional filter for a specific collector instance ID
 * @returns DQL query result with dropped data counts per collector and signal type
 */
export const listCollectorDroppedData = async (
  dtClient: HttpClient,
  timeframe: string = '1h',
  instanceFilter?: string,
) => {
  const instanceFilterClause = instanceFilter ? `| filter service.instance.id == "${instanceFilter}"` : '';

  const dql = `
    timeseries {
      dropped_spans = sum(otelcol_processor_dropped_spans),
      dropped_metrics = sum(otelcol_processor_dropped_metrics),
      dropped_logs = sum(otelcol_processor_dropped_log_records)
    }, from: now()-${timeframe}, to: now(), by: {service.instance.id}
    ${instanceFilterClause}
    | fieldsAdd dropped_spans_total = arraySum(dropped_spans)
    | fieldsAdd dropped_metrics_total = arraySum(dropped_metrics)
    | fieldsAdd dropped_logs_total = arraySum(dropped_logs)
    | fieldsAdd total_dropped = dropped_spans_total + dropped_metrics_total + dropped_logs_total
    | filter total_dropped > 0
    | sort total_dropped desc
  `;

  return await executeDql(dtClient, {
    query: dql,
    maxResultRecords: 500,
    maxResultBytes: 2 * 1024 * 1024, // 2MB - low cost
  });
};

/**
 * Detect OpenTelemetry Collector restarts by comparing current vs previous uptime
 * A restart is detected when uptime decreases (counter reset)
 * @param dtClient Dynatrace HTTP Client
 * @param timeframe Timeframe to analyze (e.g., '1h', '24h', '7d'). Default: '24h'
 * @param instanceFilter Optional filter for a specific collector instance ID
 * @returns DQL query result with collectors that restarted and their min uptime (indicating restart)
 */
export const checkCollectorRestarts = async (
  dtClient: HttpClient,
  timeframe: string = '24h',
  instanceFilter?: string,
) => {
  const instanceFilterClause = instanceFilter ? `| filter service.instance.id == "${instanceFilter}"` : '';

  const dql = `
    timeseries {
      min_uptime = min(otelcol_process_uptime),
      max_uptime = max(otelcol_process_uptime)
    }, from: now()-${timeframe}, to: now(), by: {service.instance.id, service.name}
    ${instanceFilterClause}
    | fieldsAdd uptime_decreased = if(min_uptime < max_uptime * 0.5, then: true, else: false)
    | filter uptime_decreased == true
    | fieldsAdd min_uptime_hours = min_uptime / 3600
    | sort min_uptime_hours asc
  `;

  return await executeDql(dtClient, {
    query: dql,
    maxResultRecords: 500,
    maxResultBytes: 2 * 1024 * 1024, // 2MB - low cost
  });
};

/**
 * Get throughput metrics for OpenTelemetry Collectors
 * Shows accepted and refused spans, metrics, and logs per collector
 * @param dtClient Dynatrace HTTP Client
 * @param timeframe Timeframe to analyze (e.g., '1h', '24h', '7d'). Default: '1h'
 * @param instanceFilter Optional filter for a specific collector instance ID
 * @returns DQL query result with throughput metrics per collector
 */
export const getCollectorThroughput = async (
  dtClient: HttpClient,
  timeframe: string = '1h',
  instanceFilter?: string,
) => {
  const instanceFilterClause = instanceFilter ? `| filter service.instance.id == "${instanceFilter}"` : '';

  const dql = `
    timeseries {
      accepted_spans = sum(otelcol_receiver_accepted_spans),
      accepted_metrics = sum(otelcol_receiver_accepted_metric_points),
      accepted_logs = sum(otelcol_receiver_accepted_log_records),
      refused_spans = sum(otelcol_receiver_refused_spans),
      refused_metrics = sum(otelcol_receiver_refused_metric_points),
      refused_logs = sum(otelcol_receiver_refused_log_records)
    }, from: now()-${timeframe}, to: now(), by: {service.instance.id, service.name}
    ${instanceFilterClause}
    | fieldsAdd accepted_spans_total = arraySum(accepted_spans)
    | fieldsAdd accepted_metrics_total = arraySum(accepted_metrics)
    | fieldsAdd accepted_logs_total = arraySum(accepted_logs)
    | fieldsAdd refused_spans_total = arraySum(refused_spans)
    | fieldsAdd refused_metrics_total = arraySum(refused_metrics)
    | fieldsAdd refused_logs_total = arraySum(refused_logs)
    | fieldsAdd total_accepted = accepted_spans_total + accepted_metrics_total + accepted_logs_total
    | fieldsAdd total_refused = refused_spans_total + refused_metrics_total + refused_logs_total
    | fieldsAdd refusal_rate_pct = if(total_accepted + total_refused > 0, 
        then: (total_refused / (total_accepted + total_refused)) * 100, else: 0)
    | sort total_accepted desc
  `;

  const result = await executeDql(dtClient, {
    query: dql,
    maxResultRecords: 500,
    maxResultBytes: 3 * 1024 * 1024, // 3MB
  });

  console.error(
    `DEBUG getCollectorThroughput: records=${result?.records?.length}, firstRecord=${JSON.stringify(result?.records?.[0])}`,
  );

  return result;
};

/**
 * Get export failure metrics for OpenTelemetry Collectors
 * Shows failed exports to backends (like Dynatrace) with reasons
 * @param dtClient Dynatrace HTTP Client
 * @param timeframe Timeframe to analyze (e.g., '1h', '24h', '7d'). Default: '1h'
 * @param instanceFilter Optional filter for a specific collector instance ID
 * @returns DQL query result with export failure counts per collector and signal type
 */
export const getCollectorExportFailures = async (
  dtClient: HttpClient,
  timeframe: string = '1h',
  instanceFilter?: string,
) => {
  const instanceFilterClause = instanceFilter ? `| filter service.instance.id == "${instanceFilter}"` : '';

  const dql = `
    timeseries {
      failed_spans = sum(otelcol_exporter_send_failed_spans),
      failed_metrics = sum(otelcol_exporter_send_failed_metric_points),
      failed_logs = sum(otelcol_exporter_send_failed_log_records),
      queue_failed_spans = sum(otelcol_exporter_enqueue_failed_spans),
      queue_failed_metrics = sum(otelcol_exporter_enqueue_failed_metric_points),
      queue_failed_logs = sum(otelcol_exporter_enqueue_failed_log_records)
    }, from: now()-${timeframe}, to: now(), by: {service.instance.id, service.name, exporter}
    ${instanceFilterClause}
    | fieldsAdd failed_spans_total = arraySum(failed_spans)
    | fieldsAdd failed_metrics_total = arraySum(failed_metrics)
    | fieldsAdd failed_logs_total = arraySum(failed_logs)
    | fieldsAdd queue_failed_spans_total = arraySum(queue_failed_spans)
    | fieldsAdd queue_failed_metrics_total = arraySum(queue_failed_metrics)
    | fieldsAdd queue_failed_logs_total = arraySum(queue_failed_logs)
    | fieldsAdd queue_failures = queue_failed_spans_total + queue_failed_metrics_total + queue_failed_logs_total
    | fieldsAdd total_failures = failed_spans_total + failed_metrics_total + failed_logs_total + queue_failures
    | filter total_failures > 0
    | sort total_failures desc
  `;

  return await executeDql(dtClient, {
    query: dql,
    maxResultRecords: 500,
    maxResultBytes: 3 * 1024 * 1024, // 3MB
  });
};

/**
 * Get comprehensive health summary for OpenTelemetry Collectors
 * Combines uptime, throughput, drops, and failures into a single view
 * @param dtClient Dynatrace HTTP Client
 * @param timeframe Timeframe to analyze (e.g., '1h', '24h', '7d'). Default: '1h'
 * @param instanceFilter Optional filter for a specific collector instance ID
 * @returns DQL query result with comprehensive health metrics per collector
 */
export const getCollectorHealthSummary = async (
  dtClient: HttpClient,
  timeframe: string = '1h',
  instanceFilter?: string,
) => {
  const instanceFilterClause = instanceFilter ? `| filter service.instance.id == "${instanceFilter}"` : '';

  const dql = `
    timeseries {
      uptime = max(otelcol_process_uptime),
      accepted_spans = sum(otelcol_receiver_accepted_spans),
      accepted_metrics = sum(otelcol_receiver_accepted_metric_points),
      accepted_logs = sum(otelcol_receiver_accepted_log_records),
      dropped_spans = sum(otelcol_processor_dropped_spans),
      dropped_metrics = sum(otelcol_processor_dropped_metrics),
      dropped_logs = sum(otelcol_processor_dropped_log_records),
      failed_spans = sum(otelcol_exporter_send_failed_spans),
      failed_metrics = sum(otelcol_exporter_send_failed_metric_points),
      failed_logs = sum(otelcol_exporter_send_failed_log_records)
    }, from: now()-${timeframe}, to: now(), by: {service.instance.id, service.name}
    ${instanceFilterClause}
    | fieldsAdd uptime_current = arrayLast(uptime)
    | fieldsAdd uptime_hours = uptime_current / 3600
    | fieldsAdd accepted_spans_total = arraySum(accepted_spans)
    | fieldsAdd accepted_metrics_total = arraySum(accepted_metrics)
    | fieldsAdd accepted_logs_total = arraySum(accepted_logs)
    | fieldsAdd dropped_spans_total = arraySum(dropped_spans)
    | fieldsAdd dropped_metrics_total = arraySum(dropped_metrics)
    | fieldsAdd dropped_logs_total = arraySum(dropped_logs)
    | fieldsAdd failed_spans_total = arraySum(failed_spans)
    | fieldsAdd failed_metrics_total = arraySum(failed_metrics)
    | fieldsAdd failed_logs_total = arraySum(failed_logs)
    | fieldsAdd total_accepted = accepted_spans_total + accepted_metrics_total + accepted_logs_total
    | fieldsAdd total_dropped = dropped_spans_total + dropped_metrics_total + dropped_logs_total
    | fieldsAdd total_failed = failed_spans_total + failed_metrics_total + failed_logs_total
    | fieldsAdd drop_rate_pct = if(total_accepted > 0, then: (total_dropped / total_accepted) * 100, else: 0)
    | fieldsAdd failure_rate_pct = if(total_accepted > 0, then: (total_failed / total_accepted) * 100, else: 0)
    | fieldsAdd health_status = if(drop_rate_pct == 0 and failure_rate_pct == 0, then: "HEALTHY",
        else: if(drop_rate_pct < 1 and failure_rate_pct < 1, then: "WARNING", else: "CRITICAL"))
    | sort health_status asc, total_accepted desc
  `;

  return await executeDql(dtClient, {
    query: dql,
    maxResultRecords: 500,
    maxResultBytes: 5 * 1024 * 1024, // 5MB
  });
};
