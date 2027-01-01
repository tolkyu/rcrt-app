import {
  statisticsPage,
  type StatisticsPageProps,
} from './_lib/statistics-page';
export default async function StatisticsPage(props: StatisticsPageProps) {
  return statisticsPage(props, true);
}
