import { default as AuthLayout } from '@/app/(auth)/layout';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <AuthLayout>
    <h1>Komponentenverträge</h1>
  </AuthLayout>,
);
