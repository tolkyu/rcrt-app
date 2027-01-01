import {
  statisticsPage,
  type StatisticsPageProps,
} from '../_lib/statistics-page';
export default async function Page(props: StatisticsPageProps) {
  return statisticsPage(props, false);
}
