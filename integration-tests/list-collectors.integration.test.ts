/**
 * Integration test for OpenTelemetry Collector monitoring capabilities
 *
 * Prerequisites:
 * - At least one OTel Collector with self-monitoring enabled
 * - Collector must be configured to send metrics to Dynatrace
 * - Required environment variables: DT_ENVIRONMENT, and either DT_PLATFORM_TOKEN or OAUTH_CLIENT_ID + OAUTH_CLIENT_SECRET
 */

import { createDtHttpClient } from '../src/authentication/dynatrace-clients';
import { listCollectors, listCollectorDroppedData, checkCollectorRestarts } from '../src/capabilities/list-collectors';
import { getDynatraceEnv } from '../src/getDynatraceEnv';

describe('OpenTelemetry Collector monitoring integration tests', () => {
  jest.setTimeout(30000); // 30 seconds timeout

  let dtClient: any;

  beforeAll(async () => {
    const { dtEnvironment, oauthClientId, oauthClientSecret, dtPlatformToken } = getDynatraceEnv();

    dtClient = await createDtHttpClient(
      dtEnvironment,
      ['app-engine:apps:run', 'storage:metrics:read'],
      oauthClientId,
      oauthClientSecret,
      dtPlatformToken,
    );
  });

  describe('list_collectors', () => {
    it('should execute successfully and return results', async () => {
      const result = await listCollectors(dtClient, '24h');

      expect(result).toBeDefined();

      if (result) {
        expect(result.records).toBeDefined();
        expect(Array.isArray(result.records)).toBe(true);

        // Log for manual verification
        console.log(`Found ${result.records.length} OpenTelemetry Collectors`);

        if (result.records.length > 0) {
          const collector = result.records[0];
          expect(collector).toHaveProperty('service.instance.id');
          expect(collector).toHaveProperty('latest_uptime');
          console.log('Sample collector:', collector);
        } else {
          console.warn(
            'No collectors found - ensure OTel Collectors with self-monitoring are deployed and sending data',
          );
        }
      }
    });

    it('should respect timeframe parameter', async () => {
      const result1h = await listCollectors(dtClient, '1h');
      const result24h = await listCollectors(dtClient, '24h');

      expect(result1h).toBeDefined();
      expect(result24h).toBeDefined();

      // 24h timeframe should potentially find same or more collectors
      // (collectors may have started/stopped between timeframes)
      if (result1h && result24h) {
        console.log(`Collectors in last 1h: ${result1h.records.length}`);
        console.log(`Collectors in last 24h: ${result24h.records.length}`);
      }
    });
  });

  describe('list_collector_dropped_data', () => {
    it('should execute successfully and return results', async () => {
      const result = await listCollectorDroppedData(dtClient, '1h');

      expect(result).toBeDefined();

      if (result) {
        expect(result.records).toBeDefined();
        expect(Array.isArray(result.records)).toBe(true);

        console.log(`Found ${result.records.length} instances of dropped data`);

        if (result.records.length > 0) {
          const dropped = result.records[0];
          expect(dropped).toHaveProperty('service.instance.id');
          expect(dropped).toHaveProperty('total_dropped');
          expect(dropped).toHaveProperty('signal_type');
          console.log('Sample dropped data:', dropped);
        } else {
          console.log('No dropped data found (this is good!)');
        }
      }
    });

    it('should filter by collector instance when specified', async () => {
      // First get a collector instance ID
      const collectors = await listCollectors(dtClient, '1h');

      if (collectors && collectors.records.length > 0) {
        const firstCollector = collectors.records[0];
        if (firstCollector) {
          const instanceId = String(firstCollector['service.instance.id']);
          const result = await listCollectorDroppedData(dtClient, '1h', instanceId);

          expect(result).toBeDefined();

          if (result) {
            expect(result.records).toBeDefined();

            // All results should be for the specified instance
            result.records.forEach((record: any) => {
              expect(record['service.instance.id']).toBe(instanceId);
            });

            console.log(`Dropped data for ${instanceId}: ${result.records.length} entries`);
          }
        }
      } else {
        console.warn('Skipping filter test - no collectors found');
      }
    });
  });

  describe('check_collector_restarts', () => {
    it('should execute successfully and return results', async () => {
      const result = await checkCollectorRestarts(dtClient, '24h');

      expect(result).toBeDefined();

      if (result) {
        expect(result.records).toBeDefined();
        expect(Array.isArray(result.records)).toBe(true);

        console.log(`Found ${result.records.length} collectors with restarts`);

        if (result.records.length > 0) {
          const restart = result.records[0];
          if (restart) {
            expect(restart).toHaveProperty('service.instance.id');
            expect(restart).toHaveProperty('restarts');
            expect(Number(restart.restarts)).toBeGreaterThan(0);
            console.log('Sample restart data:', restart);
          }
        } else {
          console.log('No restarts detected (stable collectors!)');
        }
      }
    });
  });
});
