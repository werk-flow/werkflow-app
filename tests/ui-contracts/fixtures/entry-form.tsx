import { FoundationEntryForm } from '../foundation-form';
import { default as AuthLayout } from '@/app/(auth)/layout';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <AuthLayout>
    <FoundationEntryForm />
  </AuthLayout>,
);
