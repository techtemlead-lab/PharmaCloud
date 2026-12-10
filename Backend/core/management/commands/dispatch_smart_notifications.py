from django.core.management.base import BaseCommand

from patients.notifications import evaluate_course_notifications


class Command(BaseCommand):
    help = 'Evaluate active MedicationCourses and dispatch smart 9-day refill notifications.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--tenant-id',
            type=str,
            default=None,
            help='Optional tenant UUID to scope notification evaluation.',
        )

    def handle(self, *args, **options):
        created = evaluate_course_notifications(tenant_id=options.get('tenant_id'))
        self.stdout.write(
            self.style.SUCCESS(f'Evaluated medication courses: {len(created)} new notification(s) dispatched.')
        )
