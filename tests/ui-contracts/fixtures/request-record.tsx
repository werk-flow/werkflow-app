import { readRequestFormContract, RequestRecordContractFixture } from '../request-record-boundaries';
import { answerEveryRead } from '../background-read-boundaries';
import { mountFixture } from '../mount-fixture';

answerEveryRead(readRequestFormContract);
mountFixture(<RequestRecordContractFixture />);
